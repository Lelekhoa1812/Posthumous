import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST ?? process.env.NEON_POSTGRES_URL;
const runIntegration = !(process.env.CI && !testUrl);

if (runIntegration) {
  if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST required");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

describe.skipIf(!runIntegration)("people removal", () => {
  let closeDb: () => Promise<void>;
  let withOwner: typeof import("@posthumous/db").withOwner;
  let services: typeof import("../../src/index");
  let fixtureAccount: typeof import("./helpers").fixtureAccount;
  let fixtureIdent: typeof import("./helpers").fixtureIdent;
  let attestAdult: typeof import("./helpers").attestAdult;
  let stepUpNow: typeof import("./helpers").stepUpNow;

  let owner: string;
  let guest: string;
  let subjectId: string;
  let workspaceId: string;
  let membershipId: string;

  beforeAll(async () => {
    const helpers = await import("./helpers");
    fixtureAccount = helpers.fixtureAccount;
    fixtureIdent = helpers.fixtureIdent;
    attestAdult = helpers.attestAdult;
    stepUpNow = helpers.stepUpNow;
    const db = await import("@posthumous/db");
    closeDb = db.closeDb;
    withOwner = db.withOwner;
    services = await import("../../src/index");
    owner = await fixtureAccount(fixtureIdent("rm-owner", run));
    guest = await fixtureAccount(fixtureIdent("rm-guest", run));
    await attestAdult(owner);
    await attestAdult(guest);
    const ws = await services.createWorkspace({ accountId: owner }, { name: `Remove ${run}` });
    workspaceId = ws.id;
    const subj = await services.createSubject({ accountId: owner }, { workspaceId, displayName: `Rem ${run}`, locale: "en" });
    subjectId = subj.id;
    await withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values([
          { workspace_id: workspaceId, account_id: owner, subject_id: subjectId, role: "OWNER", granted_by: owner, status: "ACTIVE" },
          { workspace_id: workspaceId, account_id: guest, subject_id: subjectId, role: "VIEWER", granted_by: owner, status: "ACTIVE" },
        ])
        .execute();
    });
    membershipId = await withOwner(async (tx) => {
      const row = await tx
        .selectFrom("memberships")
        .select("id")
        .where("account_id", "=", guest)
        .where("subject_id", "=", subjectId)
        .executeTakeFirstOrThrow();
      return row.id;
    });
  }, 120_000);

  afterAll(async () => {
    await closeDb?.();
  });

  it("removes a listener and revokes membership", async () => {
    await services.removeFromMemorial({ accountId: owner }, { subjectId, membershipId }, { stepUp: stepUpNow() });
    const row = await withOwner((tx) =>
      tx.selectFrom("memberships").select("status").where("id", "=", membershipId).executeTakeFirstOrThrow(),
    );
    expect(row.status).toBe("REVOKED");
  });
});