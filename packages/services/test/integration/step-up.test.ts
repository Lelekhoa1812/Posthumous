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

/**
 * Email step-up on the test branch. The code comes from the test-only mock sender, which stands in for the Neon Auth
 * email-code adapter. No email is sent.
 */
describe.skipIf(!runIntegration)("email step-up for privileged actions (test branch)", () => {
  let services: typeof import("../../src/index");
  let helpers: typeof import("./helpers");
  let db: typeof import("@posthumous/db");

  let grantee: string;

  /** A fresh account with its own self memorial, so each case starts with no grant and no open code. */
  async function keeper(label: string): Promise<{ accountId: string; subjectId: string }> {
    const accountId = await helpers.fixtureAccount(helpers.fixtureIdent(`su-${label}`, run));
    await helpers.attestAdult(accountId);
    const memorial = await services.createMemorial(
      { accountId },
      { displayName: `Step ${label}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    return { accountId, subjectId: memorial.subjectId };
  }

  async function emailOf(accountId: string): Promise<string> {
    const row = await helpers.withOwnerTxn((tx) =>
      tx.selectFrom("accounts").select("email").where("id", "=", accountId).executeTakeFirstOrThrow(),
    );
    if (!row.email) throw new Error("fixture account has no email");
    return row.email;
  }

  async function codeFor(accountId: string): Promise<string> {
    const code = helpers.stepUpMockSender.codes.get(await emailOf(accountId));
    if (!code) throw new Error("no mock code");
    return code;
  }

  function grantBody(subjectId: string) {
    return { subjectId, granteeAccountId: grantee, action: "ARCHIVE_VIEW" as const };
  }

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();
    grantee = await helpers.fixtureAccount(helpers.fixtureIdent("su-grantee", run));
    await helpers.attestAdult(grantee);
  }, 180_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  it("refuses a privileged action until a code is requested and verified, then allows it", async () => {
    const { accountId, subjectId } = await keeper("flow");

    await expect(services.createGrant({ accountId }, grantBody(subjectId))).rejects.toMatchObject({ code: "step_up_required" });

    const requested = await services.requestStepUp({ accountId });
    expect(requested.codeLength).toBe(6);
    expect(new Date(requested.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const code = await codeFor(accountId);

    const verified = await services.verifyStepUp({ accountId }, { code });
    expect(new Date(verified.verifiedUntil).getTime()).toBeGreaterThan(Date.now());

    await expect(services.createGrant({ accountId }, grantBody(subjectId))).resolves.toMatchObject({ action: "ARCHIVE_VIEW" });
  });

  it("locks after five wrong codes, and refuses the right code afterwards", async () => {
    const { accountId, subjectId } = await keeper("locked");
    await services.requestStepUp({ accountId });
    const right = await codeFor(accountId);
    const wrong = right === "000000" ? "000001" : "000000";

    for (let used = 1; used <= 5; used += 1) {
      await expect(services.verifyStepUp({ accountId }, { code: wrong })).rejects.toMatchObject({
        code: "invalid",
        message: "step_up_code_invalid",
        reasons: [`attempts_left:${5 - used}`],
      });
    }

    await expect(services.verifyStepUp({ accountId }, { code: right })).rejects.toMatchObject({
      code: "rate_limited",
      message: "step_up_locked",
    });
    await expect(services.createGrant({ accountId }, grantBody(subjectId))).rejects.toMatchObject({ code: "step_up_required" });
  });

  it("refuses a privileged action once the grant has expired", async () => {
    const { accountId, subjectId } = await keeper("expired");
    // A grant that was verified 20 minutes ago and ran out 10 minutes ago. Written directly, because grants are final.
    await helpers.withOwnerTxn(async (tx) => {
      const challenge = await tx
        .insertInto("step_up_challenges")
        .values({
          account_id: accountId,
          created_at: new Date(Date.now() - 25 * 60_000),
          expires_at: new Date(Date.now() - 15 * 60_000),
          attempts: 1,
          consumed_at: new Date(Date.now() - 20 * 60_000),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await tx
        .insertInto("step_up_grants")
        .values({
          account_id: accountId,
          challenge_id: challenge.id,
          verified_at: new Date(Date.now() - 20 * 60_000),
          expires_at: new Date(Date.now() - 10 * 60_000),
        })
        .execute();
    });

    await expect(services.createGrant({ accountId }, grantBody(subjectId))).rejects.toMatchObject({ code: "step_up_required" });
  });

  it("issues at most three codes in fifteen minutes", async () => {
    const { accountId } = await keeper("rate");
    await services.requestStepUp({ accountId });
    await services.requestStepUp({ accountId });
    await services.requestStepUp({ accountId });
    await expect(services.requestStepUp({ accountId })).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("does not let a second account use the first account's code", async () => {
    const first = await keeper("own-a");
    const second = await keeper("own-b");
    await services.requestStepUp({ accountId: first.accountId });
    const code = await codeFor(first.accountId);
    await expect(services.verifyStepUp({ accountId: second.accountId }, { code })).rejects.toMatchObject({
      code: "step_up_required",
    });
  });

  it("binds step-up challenges and grants to the requesting session fingerprint (0042)", async () => {
    const { accountId, subjectId } = await keeper("session");
    const sessionA = "a".repeat(64);
    const sessionB = "b".repeat(64);

    await services.requestStepUp({ accountId, sessionFingerprint: sessionA });
    const code = await codeFor(accountId);

    // Session B cannot verify a challenge issued in Session A.
    await expect(
      services.verifyStepUp({ accountId, sessionFingerprint: sessionB }, { code }),
    ).rejects.toMatchObject({ code: "step_up_required" });

    // Session A verifies and can execute privileged mutations.
    await expect(
      services.verifyStepUp({ accountId, sessionFingerprint: sessionA }, { code }),
    ).resolves.toMatchObject({ verifiedUntil: expect.any(String) });

    // Session B and an unbound actor cannot reuse Session A's grant.
    await expect(
      services.createGrant({ accountId, sessionFingerprint: sessionB }, grantBody(subjectId)),
    ).rejects.toMatchObject({ code: "step_up_required" });
    await expect(services.createGrant({ accountId }, grantBody(subjectId))).rejects.toMatchObject({
      code: "step_up_required",
    });

    // Session A succeeds.
    await expect(
      services.createGrant({ accountId, sessionFingerprint: sessionA }, grantBody(subjectId)),
    ).resolves.toMatchObject({ action: "ARCHIVE_VIEW" });
  });
});
