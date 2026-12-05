import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);

if (runIntegration) {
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
