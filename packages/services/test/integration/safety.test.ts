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

describe.skipIf(!runIntegration)("concern reports on the test branch", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let owner = "";
  let contributor = "";
  let viewer = "";
  let stranger = "";
  let workspaceId = "";
  let subjectId = "";

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    [owner, contributor, viewer, stranger] = await Promise.all(
      ["owner", "contributor", "viewer", "stranger"].map((label) => helpers.fixtureAccount(helpers.fixtureIdent(`safety-${label}`, run))),
    ) as [string, string, string, string];
    for (const account of [owner, contributor, viewer, stranger]) await helpers.attestAdult(account);
    workspaceId = await db.withActor({ accountId: owner }, async (tx) => {
      const created = await db.sql<{ id: string }>`select app.create_workspace(${`Safety ${run}`}) as id`.execute(tx);
      return created.rows[0]!.id;
    });
    subjectId = await db.withActor({ accountId: owner }, async (tx) => {
      const subject = await tx
        .insertInto("subjects")
        .values({ workspace_id: workspaceId, display_name: `Safety Keeper ${run}`, is_fixture: true, owner_account_id: owner, locale: "en" })
        .returning("id")
        .executeTakeFirstOrThrow();
      await tx
        .insertInto("memberships")
        .values([
          { workspace_id: workspaceId, account_id: contributor, subject_id: subject.id, role: "CONTRIBUTOR", granted_by: owner, status: "ACTIVE" },
          { workspace_id: workspaceId, account_id: viewer, subject_id: subject.id, role: "VIEWER", granted_by: owner, status: "ACTIVE" },
        ])
        .execute();
      return subject.id;
    });
  }, 180_000);

  afterAll(async () => {
    if (db && workspaceId) {
      await db
        .withOwner(async (tx) => {
          for (const table of ["misuse_reports", "authority_cases", "memberships", "subjects"] as const) {
            await tx.deleteFrom(table).where("workspace_id", "=", workspaceId).execute();
          }
          await tx.deleteFrom("workspaces").where("id", "=", workspaceId).execute();
        })
        .catch(() => console.info("safety_cleanup_failed", { workspaceId }));
    }
    await db?.closeDb();
  }, 180_000);

  it("lets a viewer report, keeps the list to stewards and closes once", async () => {
    const filed = await services.fileReport({ accountId: viewer }, { subjectId, category: "OTHER", note: "Please check this." });
    expect(filed.state).toBe("OPEN");
    await expect(services.fileReport({ accountId: stranger }, { subjectId, category: "OTHER" })).rejects.toMatchObject({
      code: expect.stringMatching(/forbidden|not_found/),
    });
    for (const accountId of [viewer, contributor]) {
      await expect(services.listReports({ accountId }, { subjectId, limit: 20 })).rejects.toMatchObject({ code: "forbidden" });
      await expect(services.listMemorialJobs({ accountId }, { subjectId, limit: 20 })).rejects.toMatchObject({ code: "forbidden" });
      await expect(services.closeReport({ accountId }, { reportId: filed.id })).rejects.toThrow();
    }
    const listed = await services.listReports({ accountId: owner }, { subjectId, limit: 20 });
    expect(listed.map((report) => report.id)).toEqual([filed.id]);
    expect(await services.listMemorialJobs({ accountId: owner }, { subjectId, limit: 20 })).toEqual([]);
    const closed = await services.closeReport({ accountId: owner }, { reportId: filed.id });
    expect(closed.state).toBe("RESOLVED");
    await expect(services.closeReport({ accountId: owner }, { reportId: filed.id })).rejects.toMatchObject({ code: "conflict" });
    const dispute = await services.openDisputeCase({ accountId: owner }, { subjectId, reason: "Test dispute." });
    expect(dispute.type).toBe("DISPUTE");
  }, 180_000);

  it("holds the open-report cap when requests arrive together", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 13 }, () => services.fileReport({ accountId: contributor }, { subjectId, category: "OTHER" })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(services.REPORT_OPEN_CAP_PER_DAY);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "rate_limited" });
    }
  }, 180_000);
});
