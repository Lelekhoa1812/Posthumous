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

  async function draft(input: { fidelity?: string; segments?: string[]; locale?: string } = {}) {
    const manifest = (input.segments ?? segmentIds).map((segmentId) => ({ segmentId, version: 1 }));
    const style = { sampleSegments: manifest.length, sampleWords: 40, fidelity: input.fidelity ?? "MEDIUM", signaturePhrases: [] };
    return db.withOwner(async (tx) =>
      (
        await tx
          .insertInto("persona_versions")
          .values({
            workspace_id: workspaceId, subject_id: subjectId, relationship_scope: null, locale: input.locale ?? "en-AU",
            style_json: db.sql`${JSON.stringify(style)}::jsonb`, evidence_manifest: db.sql`${JSON.stringify(manifest)}::jsonb`,
            consent_version: 1, model_version: "idiolect-v1", state: "DRAFT",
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

    const stale = await draft({ segments: segmentIds });
    await db.withOwner((tx) => tx.updateTable("segments").set({ review_state: "PENDING" }).where("id", "=", segmentIds[0]!).execute());
    const before = await epoch();
    await expect(services.approvePersona({ accountId: self }, { subjectId, versionId: stale })).rejects.toMatchObject({
      code: "conflict", message: "persona_not_eligible", reasons: ["EVIDENCE_CHANGED"],
    });
    expect(await stateOf(stale)).toBe("DRAFT");
    expect(await epoch()).toBe(before);
    const studio = await services.loadPersonaStudio({ accountId: self }, subjectId);
    expect(studio.versions.find((v) => v.id === stale)?.eligibility.reasons).toContain("EVIDENCE_CHANGED");
    await db.withOwner((tx) => tx.updateTable("segments").set({ review_state: "APPROVED" }).where("id", "=", segmentIds[0]!).execute());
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
});
