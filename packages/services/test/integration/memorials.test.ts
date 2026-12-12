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

describe.skipIf(!runIntegration)("memorial creation and listing (test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let keeper: string;
  let other: string;

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    keeper = await helpers.fixtureAccount(helpers.fixtureIdent("mem-keeper", run));
    other = await helpers.fixtureAccount(helpers.fixtureIdent("mem-other", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(keeper);
  });

  afterAll(async () => {
    await db?.closeDb();
  });

  it("creates a memorial for someone who has died, with the death attested by the keeper", async () => {
    const m = await services.createMemorial(
      { accountId: keeper },
      { displayName: "Bà Nội", locale: "vi", kind: "deceased", deathConfirmed: true, adultConfirmed: true },
    );
    expect(m).toMatchObject({ role: "keeper", lifecycleState: "DRAFT", deceasedAttested: true, canManage: true, voiceState: null });
    const opened = await services.openPosthumousMemorial(
      { accountId: keeper },
      { subjectId: m.subjectId, termsVersion: "posthumous-terms-2026-12", includeVoice: true },
    );
    expect(opened.lifecycleState).toBe("ACTIVE_MEMORIAL");
    // The keeper who just opened it can gather stories straight away (archive consent comes from the same terms).
    const desk = await services.getStoryDesk({ accountId: keeper }, m.subjectId);
    expect(desk.stories).toEqual([]);
  });

  it("creates a self memorial where the account holds the subject seat and is enrolled", async () => {
    const m = await services.createMemorial(
      { accountId: keeper },
      { displayName: "Me", locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    expect(m).toMatchObject({ role: "self", lifecycleState: "ENROLLED", deceasedAttested: false, canManage: true });
    expect(m.roles.sort()).toEqual(["OWNER", "SUBJECT"]);
  });

  it("refuses a deceased memorial without the death confirmation", async () => {
    await expect(
      services.createMemorial({ accountId: keeper }, { displayName: "X", locale: "en", kind: "deceased", deathConfirmed: false, adultConfirmed: true }),
    ).rejects.toThrow();
  });

  it("lists only the caller's memorials", async () => {
    const mine = await services.listMemorials({ accountId: keeper });
    expect(mine.items.length).toBe(2);
    const theirs = await services.listMemorials({ accountId: other });
    expect(theirs.items).toHaveLength(0);
    await expect(services.getMemorial({ accountId: other }, { subjectId: mine.items[0]!.subjectId })).rejects.toMatchObject({ code: "not_found" });
  });
});
