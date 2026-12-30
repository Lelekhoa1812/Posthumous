import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);

if (runIntegration && testUrl) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use the direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

describe.skipIf(!runIntegration)("persona version approval on the test branch", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let helpers: typeof import("./helpers");
  let self = "";
  let viewer = "";
  let executor = "";
  let workspaceId = "";
  let subjectId = "";
  let segmentIds: string[] = [];

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();
    [self, viewer, executor] = (await Promise.all(
      ["self", "viewer", "executor"].map((label) => helpers.fixtureAccount(helpers.fixtureIdent(`persona-${label}`, run))),
    )) as [string, string, string];
    for (const account of [self, viewer, executor]) await helpers.attestAdult(account);
    await helpers.grantStepUp(self);
    await helpers.grantStepUp(viewer);
    subjectId = (
      await services.createMemorial(
        { accountId: self },
        { displayName: `Persona ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
      )
    ).subjectId;
    workspaceId = (await db.withOwner((tx) => tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirstOrThrow())).workspace_id;
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent({ accountId: self }, { subjectId, purpose: "archive", version: 1, decision, policyVersion: "pilot-2026-12" });
    }
    await db.withOwner(async (tx) => {
      for (const [account, role] of [[viewer, "VIEWER"], [executor, "EXECUTOR"]] as const) {
        await tx
          .insertInto("memberships")
          .values({ workspace_id: workspaceId, account_id: account, subject_id: subjectId, role, granted_by: self, status: "ACTIVE" })
          .execute();
      }
      const asset = await tx
        .insertInto("assets")
        .values({ workspace_id: workspaceId, subject_id: subjectId, uploader_id: self, kind: "TEXT", source_origin: "FIXTURE", rights_assertion: "fixture", state: "APPROVED" })
        .returning("id")
        .executeTakeFirstOrThrow();
      const derivative = await tx
        .insertInto("derivatives")
        .values({ workspace_id: workspaceId, subject_id: subjectId, asset_id: asset.id, kind: "TEXT_EXTRACT", pipeline_version: "fixture-1", params_sha256: randomUUID().replace(/-/g, ""), status: "COMPLETE" })
        .returning("id")
        .executeTakeFirstOrThrow();
      segmentIds = [];
      for (let i = 0; i < 3; i += 1) {
        const text = `Well, you know, fictional line number ${i}.`;
        const segment = await tx
          .insertInto("segments")
          .values({
            workspace_id: workspaceId, subject_id: subjectId, derivative_id: derivative.id, asset_id: asset.id, seq: i + 1,
            kind: "PARAGRAPH", char_start: 0, char_end: text.length, native_text: text,
            language_spans: db.sql`${JSON.stringify([{ language: "en", start: 0, end: text.length }])}::jsonb`,
            attribution_state: "CONFIRMED", authored_by_subject: true, review_state: "APPROVED",
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        segmentIds.push(segment.id);
      }
    });
  }, 180_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  async function draft(
    input: { fidelity?: string; segments?: string[]; locale?: string; phrases?: string[]; scope?: string; state?: string; version?: number } = {},
  ) {
    const manifest = (input.segments ?? segmentIds).map((segmentId) => ({ segmentId, version: input.version ?? 1 }));
    const signaturePhrases = (input.phrases ?? []).map((text) => ({ text, count: 2, evidenceSegmentIds: [manifest[0]!.segmentId] }));
    const style = { sampleSegments: manifest.length, sampleWords: 40, fidelity: input.fidelity ?? "MEDIUM", signaturePhrases };
    return db.withOwner(async (tx) =>
      (
        await tx
          .insertInto("persona_versions")
          .values({
            workspace_id: workspaceId, subject_id: subjectId, relationship_scope: input.scope ?? null, locale: input.locale ?? "en-AU",
            style_json: db.sql`${JSON.stringify(style)}::jsonb`, evidence_manifest: db.sql`${JSON.stringify(manifest)}::jsonb`,
            consent_version: 1, model_version: "idiolect-v1", state: input.state ?? "DRAFT",
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id,
    );
  }

  const stateOf = async (id: string) =>
    (await db.withOwner((tx) => tx.selectFrom("persona_versions").select("state").where("id", "=", id).executeTakeFirstOrThrow())).state;
  const epoch = async () =>
    Number((await db.withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow())).policy_epoch);

  it("refuses a viewer, and an executor while the person is living, and asks for a fresh code first", async () => {
    const id = await draft();
    await expect(services.approvePersona({ accountId: viewer }, { subjectId, versionId: id })).rejects.toMatchObject({ code: "forbidden" });
    await expect(services.approvePersona({ accountId: executor }, { subjectId, versionId: id })).rejects.toMatchObject({ code: "step_up_required" });
    await helpers.grantStepUp(executor);
    await expect(services.approvePersona({ accountId: executor }, { subjectId, versionId: id })).rejects.toMatchObject({ code: "forbidden" });
    expect(await stateOf(id)).toBe("DRAFT");
  }, 120_000);

  it("refuses thin evidence and evidence that changed after the draft was built", async () => {
    const thin = await draft({ fidelity: "LOW" });
    await expect(services.approvePersona({ accountId: self }, { subjectId, versionId: thin })).rejects.toMatchObject({
      code: "conflict", message: "persona_not_eligible", reasons: ["LOW_FIDELITY"],
    });

    // A draft built from another version of a passage than the one there now.
    const stale = await draft({ version: 2 });
    const before = await epoch();
    await expect(services.approvePersona({ accountId: self }, { subjectId, versionId: stale })).rejects.toMatchObject({
      code: "conflict", message: "persona_not_eligible", reasons: ["EVIDENCE_CHANGED"],
    });
    expect(await stateOf(stale)).toBe("DRAFT");
    expect(await epoch()).toBe(before);
    const studio = await services.loadPersonaStudio({ accountId: self }, subjectId);
    expect(studio.versions.find((v) => v.id === stale)?.eligibility.reasons).toContain("EVIDENCE_CHANGED");
  }, 120_000);

  it("approves a current draft, retires the previous one, bumps the epoch once and records it", async () => {
    const first = await draft();
    const before = await epoch();
    await expect(services.approvePersona({ accountId: self }, { subjectId, versionId: first })).resolves.toMatchObject({ state: "APPROVED" });
    expect(await epoch()).toBe(before + 1);
    const second = await draft();
    await services.approvePersona({ accountId: self }, { subjectId, versionId: second });
    expect(await stateOf(first)).toBe("RETIRED");
    expect(await stateOf(second)).toBe("APPROVED");
    await expect(services.approvePersona({ accountId: self }, { subjectId, versionId: second })).rejects.toMatchObject({ code: "conflict" });
    await expect(services.approvePersona({ accountId: self }, { subjectId, versionId: randomUUID() })).rejects.toMatchObject({ code: "not_found" });
    const audit = await db.withOwner((tx) =>
      tx.selectFrom("audit_events").select("result").where("target_id", "=", second).where("action", "=", "persona.approve").execute(),
    );
    expect(audit.map((row) => row.result)).toContain("OK");
  }, 120_000);

  async function approved(segments = segmentIds) {
    const id = await draft({ segments });
    await services.approvePersona({ accountId: self }, { subjectId, versionId: id });
    return id;
  }

  it("stops using a persona the moment its words are restricted or its passage is withdrawn", async () => {
    const restricted = await approved();
    const claimId = await db.withOwner(async (tx) => {
      const entity = await tx
        .insertInto("person_entities")
        .values({ workspace_id: workspaceId, subject_id: subjectId, label: "Fixture entity" })
        .returning("id")
        .executeTakeFirstOrThrow();
      const claim = await tx
        .insertInto("claims")
        .values({
          workspace_id: workspaceId, subject_id: subjectId, subject_entity_id: entity.id, predicate: "said",
          object_json: db.sql`'{"type":"literal","value":"x"}'::jsonb`, assertion_kind: "SUBJECT_DIRECT",
          statement: "Fixture restricted claim.", review_state: "APPROVED", sensitivity: "NORMAL",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await tx
        .insertInto("claim_evidence")
        .values({ workspace_id: workspaceId, claim_id: claim.id, segment_id: segmentIds[1]!, role: "supports", quote: "fictional" })
        .execute();
      return claim.id;
    });
    expect(await stateOf(restricted)).toBe("APPROVED");
    // Through the app's own restrict path and row security, not the owner connection.
    await services.restrictClaim({ accountId: self }, { workspaceId, subjectId, claimId });
    expect(await stateOf(restricted)).toBe("REVOKED");

    const remaining = [segmentIds[0]!, segmentIds[2]!];
    const withdrawn = await approved(remaining);
    const unrelated = await draft({ segments: [segmentIds[2]!] });
    await db.withOwner((tx) => tx.updateTable("segments").set({ review_state: "REJECTED" }).where("id", "=", segmentIds[0]!).execute());
    expect(await stateOf(withdrawn)).toBe("REVOKED");
    expect(await stateOf(unrelated)).toBe("DRAFT");
    await db.withOwner((tx) => tx.updateTable("segments").set({ review_state: "APPROVED" }).where("id", "=", segmentIds[0]!).execute());
  }, 180_000);

  it("withdraws a retired persona too and stops showing its phrases", async () => {
    const old = await draft({ segments: [segmentIds[0]!], phrases: ["you know"] });
    await services.approvePersona({ accountId: self }, { subjectId, versionId: old });
    const current = await approved([segmentIds[2]!]);
    expect(await stateOf(old)).toBe("RETIRED");
    await db.withOwner((tx) => tx.updateTable("segments").set({ review_state: "REJECTED" }).where("id", "=", segmentIds[0]!).execute());
    expect(await stateOf(old)).toBe("REVOKED");
    expect(await stateOf(current)).toBe("APPROVED");
    await db.withOwner((tx) => tx.updateTable("segments").set({ review_state: "APPROVED" }).where("id", "=", segmentIds[0]!).execute());
    const studio = await services.loadPersonaStudio({ accountId: self }, subjectId);
    expect(studio.versions.find((v) => v.id === old)?.signaturePhrases).toEqual([]);
  }, 180_000);

  it("keeps an approved persona inside its memorial and its group", async () => {
    const general = await approved([segmentIds[2]!]);
    const outsider = await helpers.fixtureAccount(helpers.fixtureIdent("persona-outsider", run));
    const audienceId = await db.withOwner(async (tx) => {
      const other = await tx
        .insertInto("subjects")
        .values({ workspace_id: workspaceId, display_name: `Other ${run}`, is_fixture: true, owner_account_id: self })
        .returning("id")
        .executeTakeFirstOrThrow();
      // A member of the same workspace, but of another memorial.
      await tx
        .insertInto("memberships")
        .values({ workspace_id: workspaceId, account_id: outsider, subject_id: other.id, role: "VIEWER", granted_by: self, status: "ACTIVE" })
        .execute();
      return (
        await tx
          .insertInto("audiences")
          .values({ workspace_id: workspaceId, subject_id: subjectId, name: "Fixture group" })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
    });
    const group = await draft({ segments: [segmentIds[2]!], scope: audienceId, state: "APPROVED" });
    const visibleTo = async (accountId: string) =>
      (
        await db.withActor({ accountId }, (tx) =>
          tx.selectFrom("persona_versions").select("id").where("id", "in", [general, group]).execute(),
        )
      ).map((row) => row.id);
    expect(await visibleTo(viewer)).toEqual([general]);
    expect(await visibleTo(outsider)).toEqual([]);
    expect((await visibleTo(self)).sort()).toEqual([general, group].sort());
  }, 180_000);

  it("attaches the approved general persona when the memorial is published, and none once it is revoked", async () => {
    const memory = await import("@posthumous/memory");
    const embed = async function embedFixture(inputs: string[]) {
      return inputs.map(() => Array.from({ length: 2048 }, (_, index) => (index === 0 ? 0.2 : 0)));
    };
    const build = async () => {
      const built = await memory.buildSnapshot({ workspaceId, subjectId }, subjectId, {
        embed,
        embeddingModelId: "nim-nemotron-3.5-embed-8b-2048",
      });
      return (
        await db.withOwner((tx) => tx.selectFrom("snapshots").select("persona_version_id").where("id", "=", built.snapshotId).executeTakeFirstOrThrow())
      ).persona_version_id;
    };
    const current = await approved([segmentIds[0]!, segmentIds[2]!]);
    expect(await build()).toBe(current);
    await db.withOwner((tx) => tx.updateTable("persona_versions").set({ state: "REVOKED" }).where("id", "=", current).execute());
    expect(await build()).toBeNull();
  }, 180_000);

  it("builds a draft from usable passages, replaces the older draft and reports coverage", async () => {
    await expect(services.buildPersonaDraft({ accountId: viewer }, { subjectId })).rejects.toMatchObject({ code: "forbidden" });
    await expect(services.buildPersonaDraft({ accountId: executor }, { subjectId })).rejects.toMatchObject({ code: "forbidden" });
    const first = await services.buildPersonaDraft({ accountId: self }, { subjectId });
    const second = await services.buildPersonaDraft({ accountId: self }, { subjectId });
    expect(await stateOf(first.id)).toBe("RETIRED");
    expect(await stateOf(second.id)).toBe("DRAFT");

    const studio = await services.loadPersonaStudio({ accountId: self }, subjectId);
    expect(studio.canBuild).toBe(true);
    // The restricted passage from the earlier case is counted as approved material but never learned from.
    expect(studio.coverage.passages).toEqual({ total: 3, en: 3, vi: 0 });
    expect(studio.coverage.stories).toBe(1);
    expect(studio.coverage.files).toEqual({ image: 0, audio: 0, video: 0, document: 0 });
    expect(studio.coverage.voice).toBe(false);
    expect(studio.profiles[0]).toMatchObject({ audienceId: null, passages: 2 });
    expect(studio.versions.find((v) => v.id === second.id)?.sampleSegments).toBe(2);
  }, 180_000);

  it("previews a draft beside the original passages and saves nothing", async () => {
    const router = { calls: 0, async complete() {
      router.calls += 1;
      const payload = { lines: [] };
      return { text: JSON.stringify(payload), json: payload, model: "fake-style-model", provider: "fake", keyFp: "fake", finishReason: "stop", usage: {} };
    } };
    services.configureStoriesRuntimeForTests({ router: router as never });
    try {
      const built = await services.buildPersonaDraft({ accountId: self }, { subjectId });
      await db.withOwner((tx) =>
        tx.updateTable("persona_versions").set({ style_json: db.sql`jsonb_set(style_json, '{fidelity}', '"MEDIUM"')` }).where("id", "=", built.id).execute(),
      );
      await expect(services.previewPersona({ accountId: viewer }, { subjectId, versionId: built.id })).rejects.toMatchObject({ code: "forbidden" });
      const preview = await services.previewPersona({ accountId: self }, { subjectId, versionId: built.id });
      expect(preview.lines.map((line) => line.original).sort()).toEqual([
        "Well, you know, fictional line number 0.",
        "Well, you know, fictional line number 2.",
      ]);
      for (const line of preview.lines) expect(line.generated.length).toBeGreaterThan(0);
      expect(router.calls).toBe(1);
      expect(await stateOf(built.id)).toBe("DRAFT");

      await db.withOwner((tx) => tx.updateTable("segments").set({ review_state: "REJECTED" }).where("id", "=", segmentIds[0]!).execute());
      await expect(services.previewPersona({ accountId: self }, { subjectId, versionId: built.id })).rejects.toMatchObject({
        code: "conflict", message: "persona_not_eligible",
      });
    } finally {
      services.configureStoriesRuntimeForTests({});
    }
  }, 180_000);
});
