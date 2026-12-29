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

describe.skipIf(!runIntegration)("persona studio and executor console on the test branch", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let self = "";
  let viewer = "";
  let workspaceId = "";
  let subjectId = "";

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();
    [self, viewer] = await Promise.all(
      ["self", "viewer"].map((label) => helpers.fixtureAccount(helpers.fixtureIdent(`console-${label}`, run))),
    ) as [string, string];
    for (const account of [self, viewer]) await helpers.attestAdult(account);
    await helpers.grantStepUp(self);
    subjectId = (await services.createMemorial(
      { accountId: self },
      { displayName: `Console Self ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    )).subjectId;
    workspaceId = (await db.withOwner((tx) => tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirstOrThrow())).workspace_id;
    await db.withActor({ accountId: self }, (tx) =>
      tx
        .insertInto("memberships")
        .values({ workspace_id: workspaceId, account_id: viewer, subject_id: subjectId, role: "VIEWER", granted_by: self, status: "ACTIVE" })
        .execute(),
    );
  }, 180_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  it("shows stewards both consoles, refuses a viewer and offers only the allowed lifecycle button", async () => {
    await expect(services.loadPersonaStudio({ accountId: viewer }, subjectId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(services.loadExecutorConsole({ accountId: viewer }, subjectId)).rejects.toMatchObject({ code: "forbidden" });

    expect((await services.loadPersonaStudio({ accountId: self }, subjectId)).versions).toEqual([]);
    const before = await services.loadExecutorConsole({ accountId: self }, subjectId);
    expect(before).toMatchObject({ frozen: false, canFreeze: true, canRestore: false });

    await services.openDisputeCase({ accountId: self }, { subjectId, reason: "Fictional dispute reason." });
    await services.transitionSubject({ accountId: self }, { subjectId, event: "freeze" });
    const after = await services.loadExecutorConsole({ accountId: self }, subjectId);
    expect(after).toMatchObject({ frozen: true, canFreeze: false, canRestore: false });
    expect(after.disputes).toHaveLength(1);
    expect(JSON.stringify(after)).not.toContain("Fictional dispute reason.");
    await expect(services.transitionSubject({ accountId: self }, { subjectId, event: "restore" })).rejects.toMatchObject({ code: "forbidden" });
  }, 180_000);
});
