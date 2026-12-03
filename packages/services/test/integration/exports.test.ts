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
