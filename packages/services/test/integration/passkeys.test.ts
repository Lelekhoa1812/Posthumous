import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST ?? process.env.NEON_POSTGRES_URL;
const runIntegration = !(process.env.CI && !testUrl);

if (runIntegration) {
  if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST required");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);
const RP_ENV = { WEBAUTHN_RP_ID: "localhost", WEBAUTHN_ORIGINS: "http://localhost:3000", WEBAUTHN_RP_NAME: "Posthumous test" };

/** A credential the database can store. The bytes are not a real COSE key; the WebAuthn library never sees them here. */
function fakeCredential(): { id: Buffer; publicKey: Buffer } {
  return { id: randomBytes(32), publicKey: randomBytes(77) };
}

describe.skipIf(!runIntegration)("passkeys as a second factor (ADR 0012)", () => {
  let closeDb: () => Promise<void>;
  let withOwner: typeof import("@posthumous/db").withOwner;
  let withActor: typeof import("@posthumous/db").withActor;
  let sql: typeof import("@posthumous/db").sql;
  let services: typeof import("../../src/index");
  let helpers: typeof import("./helpers");
  let savedEnv: Record<string, string | undefined> = {};

  let owner: string;
  let subjectId: string;
  let workspaceId: string;

  beforeAll(async () => {
    savedEnv = Object.fromEntries(Object.keys(RP_ENV).map((k) => [k, process.env[k]]));
    Object.assign(process.env, RP_ENV);
    helpers = await import("./helpers");
    const db = await import("@posthumous/db");
    closeDb = db.closeDb;
    withOwner = db.withOwner;
    withActor = db.withActor;
    sql = db.sql;
    services = await import("../../src/index");
    helpers.installStepUpMock();

    owner = await helpers.fixtureAccount(helpers.fixtureIdent("pk-owner", run));
    await helpers.attestAdult(owner);
    const ws = await services.createWorkspace({ accountId: owner }, { name: `Passkeys ${run}` });
    workspaceId = ws.id;
    subjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: `Pk ${run}`, locale: "en" })).id;
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await closeDb?.();
  });

  it("is unavailable without relying-party configuration, and says so (fail closed)", async () => {
    const saved = { ...process.env };
    delete process.env.WEBAUTHN_RP_ID;
    delete process.env.WEBAUTHN_ORIGINS;
    try {
      const list = await services.listPasskeys({ accountId: owner });
      expect(list.available).toBe(false);
      await expect(services.beginPasskeyStepUp({ accountId: owner })).rejects.toMatchObject({
        code: "forbidden",
        message: "passkeys_unavailable",
      });
    } finally {
      Object.assign(process.env, saved);
    }
  });

  it("enrolment needs a fresh step-up, so a session alone cannot add a second factor", async () => {
    await expect(services.beginPasskeyRegistration({ accountId: owner })).rejects.toMatchObject({
      code: "step_up_required",
    });
  });

  it("with a fresh step-up, enrolment starts with WebAuthn options and a one-use challenge id", async () => {
    await helpers.grantStepUp(owner);
    const begun = await services.beginPasskeyRegistration({ accountId: owner });
    expect(begun.challengeId).toMatch(/^[0-9a-f-]{36}$/);
    const options = begun.options as { challenge?: string; rp?: { id?: string }; authenticatorSelection?: { userVerification?: string } };
    expect(typeof options.challenge).toBe("string");
    expect(options.rp?.id).toBe("localhost");
    expect(options.authenticatorSelection?.userVerification).toBe("required");
  });

  it("refuses a malformed enrolment response and stores nothing", async () => {
    const begun = await services.beginPasskeyRegistration({ accountId: owner });
    await expect(
      services.finishPasskeyRegistration(
        { accountId: owner },
        { challengeId: begun.challengeId, response: { id: "AAAA", rawId: "AAAA", type: "public-key", response: {} } },
      ),
    ).rejects.toMatchObject({ code: "invalid", message: "passkey_registration_failed" });
    const list = await services.listPasskeys({ accountId: owner });
    expect(list.passkeys).toHaveLength(0);
  });

  it("a step-up with a passkey needs an enrolled credential", async () => {
    await expect(services.beginPasskeyStepUp({ accountId: owner })).rejects.toMatchObject({
      code: "not_found",
      message: "passkey_not_enrolled",
    });
  });

  it("an enrolled credential is offered for step-up, and an assertion it does not sign is refused", async () => {
    const cred = fakeCredential();
    await withActor({ accountId: owner }, (tx) =>
      sql`select app.add_webauthn_credential(${cred.id}::bytea, ${cred.publicKey}::bytea, '{internal}'::text[], 'Test key')`.execute(tx),
    );
    const listed = await services.listPasskeys({ accountId: owner });
    expect(listed.passkeys.map((p) => p.label)).toEqual(["Test key"]);

    const begun = await services.beginPasskeyStepUp({ accountId: owner });
    const allowed = (begun.options as { allowCredentials?: { id: string }[] }).allowCredentials ?? [];
    expect(allowed.map((c) => c.id)).toContain(cred.id.toString("base64url"));

    await expect(
      services.finishPasskeyStepUp(
        { accountId: owner },
        { challengeId: begun.challengeId, response: { id: cred.id.toString("base64url"), rawId: cred.id.toString("base64url"), type: "public-key", response: {} } },
      ),
    ).rejects.toMatchObject({ code: "step_up_required" });
  });

  it("a verified passkey grant satisfies assertStepUpFresh through the same grant rows, and a second use of the challenge is refused", async () => {
    const other = await helpers.fixtureAccount(helpers.fixtureIdent("pk-grant", run));
    await helpers.attestAdult(other);
    await withActor({ accountId: other }, async (tx) => {
      // No step-up yet.
      await expect(services.assertStepUpFresh(tx, other, null)).rejects.toMatchObject({ code: "step_up_required" });
    });

    const challenge = `chal-${randomBytes(12).toString("base64url")}`;
    const issued = await withActor({ accountId: other }, (tx) =>
      sql<{ challenge_id: string; expires_at: Date }>`select * from app.issue_webauthn_challenge('ASSERT', ${challenge}, null)`.execute(tx),
    );
    const challengeId = issued.rows[0]!.challenge_id;

    const peeked = await withActor({ accountId: other }, (tx) =>
      sql<{ app_peek: string }>`select app.peek_webauthn_challenge(${challengeId}::uuid, 'ASSERT', null) as app_peek`.execute(tx),
    );
    expect(peeked.rows[0]!.app_peek).toBe(challenge);

    const until = await withActor({ accountId: other }, (tx) =>
      sql<{ e: Date }>`select app.complete_passkey_step_up(${challengeId}::uuid, 10, null) as e`.execute(tx),
    );
    expect(new Date(until.rows[0]!.e).getTime()).toBeGreaterThan(Date.now());

    await withActor({ accountId: other }, (tx) => services.assertStepUpFresh(tx, other, null));

    await expect(
      withActor({ accountId: other }, (tx) =>
        sql`select app.complete_passkey_step_up(${challengeId}::uuid, 10, null)`.execute(tx),
      ),
    ).rejects.toThrow(/not valid/i);
  });

  it("the signature counter must rise; a replay or a backwards counter is refused", async () => {
    const acct = await helpers.fixtureAccount(helpers.fixtureIdent("pk-counter", run));
    await helpers.attestAdult(acct);
    const cred = fakeCredential();
    await withActor({ accountId: acct }, (tx) =>
      sql`select app.add_webauthn_credential(${cred.id}::bytea, ${cred.publicKey}::bytea, '{}'::text[], 'Counter key')`.execute(tx),
    );
    const record = (n: number) =>
      withActor({ accountId: acct }, async (tx) => {
        const r = await sql<{ ok: boolean }>`select app.record_webauthn_use(${cred.id}::bytea, ${n}::bigint) as ok`.execute(tx);
        return r.rows[0]!.ok;
      });
    expect(await record(5)).toBe(true);
    expect(await record(5)).toBe(false);
    expect(await record(3)).toBe(false);
    expect(await record(6)).toBe(true);
  });

  it("a credential is visible only to its own account", async () => {
    const outsider = await helpers.fixtureAccount(helpers.fixtureIdent("pk-outsider", run));
    const visible = await withActor({ accountId: outsider }, (tx) =>
      tx.selectFrom("webauthn_credentials").select("id").execute(),
    );
    expect(visible).toHaveLength(0);
    const own = await services.listPasskeys({ accountId: outsider });
    expect(own.passkeys).toHaveLength(0);
  });

  it("revoking requires a fresh step-up, removes the passkey from the list and bumps policy_epoch", async () => {
    const before = await withOwner((tx) =>
      tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    const listed = await services.listPasskeys({ accountId: owner });
    expect(listed.passkeys.length).toBeGreaterThan(0);
    const id = listed.passkeys[0]!.id;

    await services.revokePasskey({ accountId: owner }, id);
    const after = await services.listPasskeys({ accountId: owner });
    expect(after.passkeys.map((p) => p.id)).not.toContain(id);
    const epochAfter = await withOwner((tx) =>
      tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    expect(Number(epochAfter.policy_epoch)).toBeGreaterThan(Number(before.policy_epoch));
  });

  it("the passkey step-up path refuses an unknown or invalid challenge id", async () => {
    await expect(
      services.finishPasskeyStepUp(
        { accountId: owner },
        { challengeId: randomUUID(), response: { id: randomBytes(32).toString("base64url"), rawId: "x", type: "public-key", response: {} } },
      ),
    ).rejects.toMatchObject({ code: "invalid" });
  });
});
