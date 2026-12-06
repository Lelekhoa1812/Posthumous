import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);
const hasStorage = Boolean(
  process.env.AWS_ENDPOINT_URL_S3 &&
    process.env.AWS_REGION &&
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY,
);

if (runIntegration && testUrl) {
  if (process.env.NEON_POSTGRES_URL && testUrl === process.env.NEON_POSTGRES_URL) {
    throw new Error("NEON_POSTGRES_URL_TEST must not equal NEON_POSTGRES_URL");
  }
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

/** Export request rules under real RLS (migration 0032) on the test branch. The archive build itself is not run here. */
describe.skipIf(!runIntegration)("subject exports (test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let self: string;
  let stranger: string;
  let subjectId: string;

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    self = await helpers.fixtureAccount(helpers.fixtureIdent("exp-self", run));
    stranger = await helpers.fixtureAccount(helpers.fixtureIdent("exp-stranger", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(self);
    await helpers.grantStepUp(stranger);
    const memorial = await services.createMemorial(
      { accountId: self },
      { displayName: "Export Self", locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    subjectId = memorial.subjectId;
  });

  afterAll(async () => {
    await db?.closeDb();
  });

  it("refuses an export without an active export consent", async () => {
    await expect(services.requestExport({ accountId: self }, subjectId)).rejects.toMatchObject({ message: "consent_required" });
  });

  it("lets the subject request one export at a time and never shows storage location", async () => {
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: self },
        { subjectId, purpose: "export", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }
    const first = await services.requestExport({ accountId: self }, subjectId);
    expect(first.export).toMatchObject({ subjectId, state: "REQUESTED", byteSize: null, sha256: null });
    expect(JSON.stringify(first.export)).not.toMatch(/object_?key|bucket/i);

    await expect(services.requestExport({ accountId: self }, subjectId)).rejects.toMatchObject({ message: "export_in_progress" });

    const listed = await services.listExports({ accountId: self }, subjectId);
    expect(listed.map((e) => e.id)).toContain(first.export.id);

    await expect(services.issueExportDownload({ accountId: self }, subjectId, first.export.id)).rejects.toMatchObject({
      message: "export_not_ready",
    });

    // A failed build frees the subject for a new request.
    await services.markExportFailed({ workspaceId: first.workspaceId, subjectId, exportId: first.export.id }, "build_failed");
    const failed = await services.getExport({ accountId: self }, subjectId, first.export.id);
    expect(failed).toMatchObject({ state: "FAILED", failureCode: "build_failed" });
    const second = await services.requestExport({ accountId: self }, subjectId);
    expect(second.export.id).not.toBe(first.export.id);
    await services.markExportFailed({ workspaceId: second.workspaceId, subjectId, exportId: second.export.id }, "build_failed");
  });

  it("hides exports from an account with no seat on the subject", async () => {
    await expect(services.requestExport({ accountId: stranger }, subjectId)).rejects.toThrow();
    await expect(services.listExports({ accountId: stranger }, subjectId)).rejects.toThrow();
    const visible = await db.withActor({ accountId: stranger }, (tx) =>
      tx.selectFrom("exports").select("id").where("subject_id", "=", subjectId).execute(),
    );
    expect(visible).toEqual([]);
  });

  it("does not let the app role change an export row directly", async () => {
    await expect(
      db.withActor({ accountId: self }, (tx) =>
        tx.updateTable("exports").set({ state: "READY" }).where("subject_id", "=", subjectId).execute(),
      ),
    ).rejects.toThrow();
  });
});

/**
 * Migration 0033 hardening on the test branch: the request role fails only its own export (finding 6), a READY archive
 * is refused once the subject's epoch moves (finding 1), and an expired export consent stops requests and downloads
 * (finding 5). The download link itself needs the object store, so the allow path is not exercised here.
 */
describe.skipIf(!runIntegration)("subject export hardening (0033, test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let self: string;
  let stranger: string;
  let subjectId: string;

  /** Makes an export READY with a fixture object at the subject's current epoch. Owner write, fixture only. */
  async function markFixtureReady(exportId: string): Promise<void> {
    await db.withOwner(async (tx) => {
      const subject = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();
      await tx
        .updateTable("exports")
        .set({
          state: "READY",
          bucket: "fixture-bucket",
          object_key: `fixture/${exportId}.zip`,
          byte_size: 10,
          sha256: "b".repeat(64),
          finished_at: db.sql`now()`,
          expires_at: db.sql`now() + interval '7 days'`,
          policy_epoch: subject.policy_epoch,
        })
        .where("id", "=", exportId)
        .execute();
    });
  }

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    self = await helpers.fixtureAccount(helpers.fixtureIdent("exp-hard-self", run));
    stranger = await helpers.fixtureAccount(helpers.fixtureIdent("exp-hard-stranger", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(self);
    const memorial = await services.createMemorial(
      { accountId: self },
      { displayName: "Export Hardening", locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    subjectId = memorial.subjectId;
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: self },
        { subjectId, purpose: "export", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }
  });

  afterAll(async () => {
    await db?.closeDb();
  });

  it("fails a request only for its requester, through the request role (finding 6)", async () => {
    const requested = await services.requestExport({ accountId: self }, subjectId);

    // A stranger's call matches no row: the database function checks the requester, so nothing moves.
    await services.failOwnExport({ accountId: stranger }, requested.export.id, "build_failed");
    expect(await services.getExport({ accountId: self }, subjectId, requested.export.id)).toMatchObject({ state: "REQUESTED" });

    await services.failOwnExport({ accountId: self }, requested.export.id, "build_failed");
    expect(await services.getExport({ accountId: self }, subjectId, requested.export.id)).toMatchObject({
      state: "FAILED",
      failureCode: "build_failed",
    });

    // The request role cannot write the row directly, with or without the function.
    await expect(
      db.withActor({ accountId: self }, (tx) =>
        tx.updateTable("exports").set({ state: "READY" }).where("id", "=", requested.export.id).execute(),
      ),
    ).rejects.toThrow();
  });

  it("refuses a READY archive once the subject's epoch has moved past it (finding 1)", async () => {
    const built = await services.requestExport({ accountId: self }, subjectId);
    await markFixtureReady(built.export.id);

    // Any security-relevant change bumps the epoch in its own transaction; here, a bump by the subject.
    await db.withActor({ accountId: self }, (tx) =>
      db.sql`select app.bump_policy_epoch(${subjectId}::uuid, ${"test.export_stale"})`.execute(tx),
    );
    await expect(services.issueExportDownload({ accountId: self }, subjectId, built.export.id)).rejects.toMatchObject({
      message: "export_stale",
    });
  });

  it("deletes an archive past its lifetime before marking it EXPIRED, and retries a failed delete (0038)", async () => {
    const built = await services.requestExport({ accountId: self }, subjectId);
    await markFixtureReady(built.export.id);
    await db.withOwner((tx) =>
      tx.updateTable("exports").set({ expires_at: db.sql`now() - interval '1 minute'` }).where("id", "=", built.export.id).execute(),
    );
    const key = `fixture/${built.export.id}.zip`;

    // Test-only deleters, named as mocks (AGENTS.md invariant 8).
    const mockFailingDelete = async (input: { key: string }) => {
      if (input.key === key) throw new Error("mock storage outage");
    };
    await services.expireDueExports(100, { deleteObject: mockFailingDelete });
    const stillReady = await db.withOwner((tx) => tx.selectFrom("exports").select("state").where("id", "=", built.export.id).executeTakeFirstOrThrow());
    expect(stillReady.state).toBe("READY");

    const deleted: string[] = [];
    const mockDelete = async (input: { key: string }) => {
      deleted.push(input.key);
    };
    const result = await services.expireDueExports(100, { deleteObject: mockDelete });
    expect(deleted).toContain(key);
    expect(result.expired).toBeGreaterThanOrEqual(1);
    const expired = await db.withOwner((tx) => tx.selectFrom("exports").select("state").where("id", "=", built.export.id).executeTakeFirstOrThrow());
    expect(expired.state).toBe("EXPIRED");
  });

  it("stops requests and downloads once the export consent has expired (finding 5)", async () => {
    const fresh = await services.requestExport({ accountId: self }, subjectId);
    await markFixtureReady(fresh.export.id);
    const built = await services.getExport({ accountId: self }, subjectId, fresh.export.id);
    expect(built.state).toBe("READY");

    await db.withOwner((tx) =>
      tx
        .updateTable("consent_state")
        .set({ expires_at: db.sql`now() - interval '1 day'` })
        .where("subject_id", "=", subjectId)
        .where("purpose", "=", "export")
        .execute(),
    );

    await expect(services.requestExport({ accountId: self }, subjectId)).rejects.toMatchObject({ message: "consent_required" });
    await expect(services.issueExportDownload({ accountId: self }, subjectId, built.id)).rejects.toMatchObject({ message: "consent_required" });
  });
});

/**
 * The build's claim and row read, under the job role on the test branch (migration 0033). The archive write needs the
 * object store, so the build itself is not run; the claim and the rows it would read are.
 */
describe.skipIf(!runIntegration)("subject export build claim (job role, test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let self: string;

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    self = await helpers.fixtureAccount(helpers.fixtureIdent("exp-claim-self", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(self);
  });

  afterAll(async () => {
    await db?.closeDb();
  });

  async function newConsentedSubject(): Promise<string> {
    const memorial = await services.createMemorial(
      { accountId: self },
      { displayName: "Export Claim", locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: self },
        { subjectId: memorial.subjectId, purpose: "export", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }
    return memorial.subjectId;
  }

  async function exportRow(exportId: string) {
    return db.withOwner((tx) => tx.selectFrom("exports").selectAll().where("id", "=", exportId).executeTakeFirstOrThrow());
  }

  it("claims a request once, keeps its first start time on a retry, and reads the rows the build needs", async () => {
    const subjectId = await newConsentedSubject();
    const req = await services.requestExport({ accountId: self }, subjectId);
    const input = { workspaceId: req.workspaceId, subjectId, exportId: req.export.id };

    expect(await services.claimExportForBuild(input)).toEqual({ status: "CLAIMED" });
    const claimed = await exportRow(req.export.id);
    expect(claimed).toMatchObject({ state: "BUILDING" });
    expect(claimed.policy_epoch).not.toBeNull();
    expect(claimed.build_started_at).not.toBeNull();

    // A retry of the same export is claimed again and keeps the first start time, so generatedAt does not move.
    expect(await services.claimExportForBuild(input)).toEqual({ status: "CLAIMED" });
    expect((await exportRow(req.export.id)).build_started_at?.getTime()).toBe(claimed.build_started_at?.getTime());

    // The read the build performs runs under the job role and returns the subject's rows, the export state and the epoch.
    const collected = await db.withJob({ workspaceId: req.workspaceId, subjectId }, (tx) => services.collectSubjectRows(tx, input));
    expect(collected.rows.subject.id).toBe(subjectId);
    expect(collected.exportRow.state).toBe("BUILDING");
    expect(collected.exportRow.policyEpoch).toBe(Number(claimed.policy_epoch));
    expect(collected.consentLive).toBe(true);

    await services.markExportFailed(input, "build_failed");
  });

  it("refuses to build when the subject's epoch moved after the request (export_stale)", async () => {
    const subjectId = await newConsentedSubject();
    const req = await services.requestExport({ accountId: self }, subjectId);
    await db.withActor({ accountId: self }, (tx) =>
      db.sql`select app.bump_policy_epoch(${subjectId}::uuid, ${"test.claim_stale"})`.execute(tx),
    );
    const input = { workspaceId: req.workspaceId, subjectId, exportId: req.export.id };
    expect(await services.claimExportForBuild(input)).toEqual({ status: "FAILED", failureCode: "export_stale" });
    expect(await services.getExport({ accountId: self }, subjectId, req.export.id)).toMatchObject({
      state: "FAILED",
      failureCode: "export_stale",
    });
  });

  it("treats a request older than the stale window as build_timeout, and never builds it", async () => {
    const subjectId = await newConsentedSubject();
    const req = await services.requestExport({ accountId: self }, subjectId);
    await db.withOwner((tx) =>
      tx.updateTable("exports").set({ created_at: db.sql`now() - interval '3 hours'` }).where("id", "=", req.export.id).execute(),
    );
    const input = { workspaceId: req.workspaceId, subjectId, exportId: req.export.id };
    expect(await services.claimExportForBuild(input)).toEqual({ status: "FAILED", failureCode: "build_timeout" });
    expect(await services.getExport({ accountId: self }, subjectId, req.export.id)).toMatchObject({
      state: "FAILED",
      failureCode: "build_timeout",
    });
    // A stale request no longer blocks a new one.
    const next = await services.requestExport({ accountId: self }, subjectId);
    expect(next.export.id).not.toBe(req.export.id);
    await services.markExportFailed({ workspaceId: next.workspaceId, subjectId, exportId: next.export.id }, "build_failed");
  });
});

/**
 * Live Neon test-branch checks for `effectiveExportScope` (EXECUTOR vs SUBJECT) and third-party original exclusion
 * during planning (`collectSubjectRows` + `planSubjectExport`). Runs without requiring S3 credentials.
 */
describe.skipIf(!runIntegration)("subject export authority scope (EXECUTOR vs SUBJECT) & third-party exclusion (test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let self: string;
  let executor: string;
  let workspaceId: string;
  let subjectId: string;
  let selfAssetId: string;
  let thirdPartyAssetId: string;

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();

    self = await helpers.fixtureAccount(helpers.fixtureIdent("exp-scope-self", run));
    executor = await helpers.fixtureAccount(helpers.fixtureIdent("exp-scope-exec", run));
    await helpers.attestAdult(self);
    await helpers.attestAdult(executor);
    await helpers.grantStepUp(self);
    await helpers.grantStepUp(executor);

    const memorial = await services.createMemorial(
      { accountId: self },
      { displayName: `Export Scope ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    workspaceId = memorial.workspaceId;
    subjectId = memorial.subjectId;

    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: self },
        { subjectId, purpose: "export", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }

    // Seat an EXECUTOR with a live whole-subject EXPORT grant.
    await db.withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values({
          workspace_id: workspaceId,
          account_id: executor,
          subject_id: subjectId,
          role: "EXECUTOR",
          granted_by: self,
          status: "ACTIVE",
        })
        .execute();
    });
    await services.createGrant(
      { accountId: self },
      { subjectId, granteeAccountId: executor, action: "EXPORT" },
    );

    // Seed two APPROVED assets with AVAILABLE blobs:
    // 1) selfAssetId: subject-attributed segment -> included for SUBJECT, excluded for EXECUTOR.
    // 2) thirdPartyAssetId: THIRD_PARTY-attributed segment -> excluded even for SUBJECT!
    await db.withOwner(async (tx) => {
      const seedAssetWithOriginal = async (opts: { filename: string; attribution: "CONFIRMED" | "THIRD_PARTY"; text: string }) => {
        const blob = await tx
          .insertInto("blobs")
          .values({
            workspace_id: workspaceId,
            bucket: "fixture-bucket",
            object_key: `ws/${workspaceId}/originals/fixture-${randomUUID()}`,
            mime: "text/plain",
            size_bytes: Buffer.byteLength(opts.text),
            sha256: createHash("sha256").update(opts.text).digest("hex"),
            state: "AVAILABLE",
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        const asset = await tx
          .insertInto("assets")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            uploader_id: self,
            kind: "TEXT",
            original_blob_id: blob.id,
            original_filename: opts.filename,
            source_origin: "FIXTURE",
            rights_assertion: "SELF_OWNED",
            state: "APPROVED",
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        const deriv = await tx
          .insertInto("derivatives")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            asset_id: asset.id,
            kind: "TEXT_EXTRACT",
            pipeline_version: "exp-scope-fixture",
            params_sha256: `exp-${asset.id}`,
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        await tx
          .insertInto("segments")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            derivative_id: deriv.id,
            asset_id: asset.id,
            seq: 1,
            kind: "PARAGRAPH",
            native_text: opts.text,
            attribution_state: opts.attribution,
            review_state: "APPROVED",
            authored_by_subject: opts.attribution === "CONFIRMED",
          })
          .execute();

        return asset.id;
      };

      selfAssetId = await seedAssetWithOriginal({
        filename: "subject-note.txt",
        attribution: "CONFIRMED",
        text: "Subject's own handwritten note.",
      });
      thirdPartyAssetId = await seedAssetWithOriginal({
        filename: "guest-note.txt",
        attribution: "THIRD_PARTY",
        text: "A third-party guest's recording.",
      });
    });
  }, 120_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  it("keeps includeOriginals=true for SUBJECT while excluding THIRD_PARTY originals, and strips includeOriginals for EXECUTOR", async () => {
    // 1. SUBJECT requests with includeOriginals: true -> preserved, but THIRD_PARTY original is excluded by planner.
    const subjectReq = await services.requestExport({ accountId: self }, subjectId, { includeOriginals: true });
    expect(subjectReq.export.scope.includeOriginals).toBe(true);
    expect(services.effectiveExportScope("SUBJECT", subjectReq.export.scope).includeOriginals).toBe(true);

    const subjectJob = { workspaceId, subjectId, exportId: subjectReq.export.id };
    expect(await services.claimExportForBuild(subjectJob)).toEqual({ status: "CLAIMED" });
    const subjectCollected = await db.withJob({ workspaceId, subjectId }, (tx) => services.collectSubjectRows(tx, subjectJob));
    const subjectPlan = services.planSubjectExport({ rows: subjectCollected.rows, scope: subjectReq.export.scope });
    expect(subjectPlan.originals.map((o) => o.assetId)).toEqual([selfAssetId]);
    expect(subjectPlan.originals.map((o) => o.assetId)).not.toContain(thirdPartyAssetId);
    expect(subjectPlan.counts.originals).toBe(1);
    expect(subjectPlan.counts.excludedThirdParty).toBe(1);
    await services.markExportFailed(subjectJob, "build_failed");

    // 2. EXECUTOR requests with includeOriginals: true -> effectiveExportScope forces includeOriginals=false!
    const execReq = await services.requestExport({ accountId: executor }, subjectId, { includeOriginals: true });
    expect(execReq.export.scope.includeOriginals).toBe(false);
    expect(services.effectiveExportScope("EXECUTOR", { includeOriginals: true, includeVoiceRecords: true }).includeOriginals).toBe(false);

    const execJob = { workspaceId, subjectId, exportId: execReq.export.id };
    expect(await services.claimExportForBuild(execJob)).toEqual({ status: "CLAIMED" });
    const execCollected = await db.withJob({ workspaceId, subjectId }, (tx) => services.collectSubjectRows(tx, execJob));
    const execPlan = services.planSubjectExport({ rows: execCollected.rows, scope: execReq.export.scope });
    expect(execPlan.originals).toEqual([]);
    expect(execPlan.counts.originals).toBe(0);
    await services.markExportFailed(execJob, "build_failed");
  });
});

/**
 * Live end-to-end export archive build + presigned download allow-path + epoch-bump `export_stale` refusal
 * against Neon test branch + configured S3 object store. Cleanly skipped when S3 env is absent (e.g. CI).
 */
describe.skipIf(!runIntegration || !hasStorage)("subject export archive build & download allow-path (S3 + test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let storage: typeof import("@posthumous/storage");
  let self: string;
  let executor: string;
  let workspaceId: string;
  let subjectId: string;
  const uploadedKeys: string[] = [];

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    storage = await import("@posthumous/storage");
    helpers.installStepUpMock();

    self = await helpers.fixtureAccount(helpers.fixtureIdent("exp-build-self", run));
    executor = await helpers.fixtureAccount(helpers.fixtureIdent("exp-build-exec", run));
    await helpers.attestAdult(self);
    await helpers.attestAdult(executor);
    await helpers.grantStepUp(self);
    await helpers.grantStepUp(executor);

    const memorial = await services.createMemorial(
      { accountId: self },
      { displayName: `Export Live Build ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    workspaceId = memorial.workspaceId;
    subjectId = memorial.subjectId;

    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: self },
        { subjectId, purpose: "export", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }

    await db.withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values({
          workspace_id: workspaceId,
          account_id: executor,
          subject_id: subjectId,
          role: "EXECUTOR",
          granted_by: self,
          status: "ACTIVE",
        })
        .execute();
    });
    await services.createGrant(
      { accountId: self },
      { subjectId, granteeAccountId: executor, action: "EXPORT" },
    );

    // Upload a real fixture original to S3 for the subject-attributed asset.
    const originalBytes = new TextEncoder().encode(`Sunday canal story ${run}\n`);
    const originalSha = createHash("sha256").update(originalBytes).digest("hex");
    const blobUuid = randomUUID();
    const originalKey = storage.originalObjectKey(workspaceId, blobUuid);
    const stored = await storage.putObjectBytes({
      key: originalKey,
      bytes: originalBytes,
      contentType: "text/plain; charset=utf-8",
    });
    uploadedKeys.push(stored.key);

    await db.withOwner(async (tx) => {
      const selfEntity = await tx
        .insertInto("person_entities")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          label: "Self",
          is_subject_self: true,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      // Asset 1: Subject-owned original present in S3 + approved segment + approved claim.
      const blob1 = await tx
        .insertInto("blobs")
        .values({
          workspace_id: workspaceId,
          bucket: stored.bucket,
          object_key: stored.key,
          mime: "text/plain",
          size_bytes: originalBytes.byteLength,
          sha256: originalSha,
          state: "AVAILABLE",
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const asset1 = await tx
        .insertInto("assets")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          uploader_id: self,
          kind: "TEXT",
          original_blob_id: blob1.id,
          original_filename: "canal-story.txt",
          source_origin: "FIXTURE",
          rights_assertion: "SELF_OWNED",
          state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const deriv1 = await tx
        .insertInto("derivatives")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          asset_id: asset1.id,
          kind: "TEXT_EXTRACT",
          pipeline_version: "exp-build-fixture",
          params_sha256: `exp-build-${asset1.id}`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const seg1 = await tx
        .insertInto("segments")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          derivative_id: deriv1.id,
          asset_id: asset1.id,
          seq: 1,
          kind: "PARAGRAPH",
          native_text: `Sunday canal story ${run}`,
          attribution_state: "CONFIRMED",
          review_state: "APPROVED",
          authored_by_subject: true,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const claim1 = await tx
        .insertInto("claims")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          subject_entity_id: selfEntity.id,
          predicate: "recounted_event",
          object_json: { value: "canal" },
          assertion_kind: "SUBJECT_DIRECT",
          statement: `Walked by the canal on Sunday (${run}).`,
          review_state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      await tx
        .insertInto("claim_evidence")
        .values({
          workspace_id: workspaceId,
          claim_id: claim1.id,
          segment_id: seg1.id,
          role: "supports",
          quote: `Sunday canal story ${run}`,
        })
        .execute();

      // Asset 2: THIRD_PARTY original — NOT uploaded to S3; build MUST exclude it without reading storage!
      const blob2 = await tx
        .insertInto("blobs")
        .values({
          workspace_id: workspaceId,
          bucket: stored.bucket,
          object_key: storage.originalObjectKey(workspaceId, randomUUID()),
          mime: "text/plain",
          size_bytes: 32,
          sha256: "c".repeat(64),
          state: "AVAILABLE",
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const asset2 = await tx
        .insertInto("assets")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          uploader_id: self,
          kind: "TEXT",
          original_blob_id: blob2.id,
          original_filename: "third-party.txt",
          source_origin: "FIXTURE",
          rights_assertion: "SELF_OWNED",
          state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const deriv2 = await tx
        .insertInto("derivatives")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          asset_id: asset2.id,
          kind: "TEXT_EXTRACT",
          pipeline_version: "exp-build-fixture",
          params_sha256: `exp-build-${asset2.id}`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      await tx
        .insertInto("segments")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          derivative_id: deriv2.id,
          asset_id: asset2.id,
          seq: 1,
          kind: "PARAGRAPH",
          native_text: "Third party speaker words.",
          attribution_state: "THIRD_PARTY",
          review_state: "APPROVED",
          authored_by_subject: false,
        })
        .execute();
    });
  }, 180_000);

  afterAll(async () => {
    for (const key of uploadedKeys) {
      await storage?.deleteObjectWithReceipt({ key }).catch(() => undefined);
    }
    await db?.closeDb();
  }, 120_000);

  it("builds a SUBJECT archive with originals (excluding THIRD_PARTY), allows download, then refuses export_stale after epoch bump", async () => {
    const req = await services.requestExport({ accountId: self }, subjectId, { includeOriginals: true });
    const input = { workspaceId, subjectId, exportId: req.export.id };

    expect(await services.claimExportForBuild(input)).toEqual({ status: "CLAIMED" });
    const built = await services.buildSubjectExportArchive(input);
    expect(built.status).toBe("READY");
    if (built.status !== "READY") throw new Error(`expected READY, got ${built.failureCode}`);

    // Track the stored export zip key for cleanup.
    const storedRow = await db.withOwner((tx) =>
      tx.selectFrom("exports").select(["object_key", "state"]).where("id", "=", req.export.id).executeTakeFirstOrThrow(),
    );
    expect(storedRow.state).toBe("READY");
    if (storedRow.object_key) uploadedKeys.push(storedRow.object_key);

    expect(built.byteSize).toBeGreaterThan(0);
    expect(built.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(built.counts).toMatchObject({
      originals: 1,
      excludedThirdParty: 1,
      segments: 1,
      claims: 1,
    });

    // Idempotent repeat call returns the stored READY result without rebuilding.
    const replay = await services.buildSubjectExportArchive(input);
    expect(replay).toEqual(built);

    // Allow-path: issueExportDownload succeeds with a signed attachment URL matching checksum & size.
    const issued = await services.issueExportDownload({ accountId: self }, subjectId, req.export.id);
    expect(issued.download.sha256).toBe(built.sha256);
    expect(issued.download.byteSize).toBe(built.byteSize);
    expect(issued.download.url).toMatch(/^https?:\/\//);
    expect(issued.download.url).toContain(`posthumous-export-${req.export.id}.zip`);
    expect(new Date(issued.download.expiresAt).getTime()).toBeGreaterThan(Date.now());

    // Security-relevant change bumps policy_epoch -> subsequent download MUST be refused with export_stale!
    await db.withActor({ accountId: self }, (tx) =>
      db.sql`select app.bump_policy_epoch(${subjectId}::uuid, ${"test.live_build_stale"})`.execute(tx),
    );
    await expect(services.issueExportDownload({ accountId: self }, subjectId, req.export.id)).rejects.toMatchObject({
      code: "conflict",
      message: "export_stale",
    });
  }, 120_000);

  it("builds an EXECUTOR archive with originals stripped and issues a valid download link", async () => {
    const req = await services.requestExport({ accountId: executor }, subjectId, { includeOriginals: true });
    expect(req.export.scope.includeOriginals).toBe(false);

    const input = { workspaceId, subjectId, exportId: req.export.id };
    expect(await services.claimExportForBuild(input)).toEqual({ status: "CLAIMED" });
    const built = await services.buildSubjectExportArchive(input);
    expect(built.status).toBe("READY");
    if (built.status !== "READY") throw new Error(`expected READY, got ${built.failureCode}`);

    const storedRow = await db.withOwner((tx) =>
      tx.selectFrom("exports").select("object_key").where("id", "=", req.export.id).executeTakeFirstOrThrow(),
    );
    if (storedRow.object_key) uploadedKeys.push(storedRow.object_key);

    expect(built.counts.originals).toBe(0);
    expect(built.counts.claims).toBe(1);

    const issued = await services.issueExportDownload({ accountId: executor }, subjectId, req.export.id);
    expect(issued.download.sha256).toBe(built.sha256);
    expect(issued.download.url).toContain(`posthumous-export-${req.export.id}.zip`);
  }, 120_000);
});
