import { randomUUID } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import {
  FinishPasskeyRegistrationRequestSchema,
  FinishPasskeyStepUpRequestSchema,
  PasskeyChallengeResponseSchema,
  PasskeyListResponseSchema,
  UuidSchema,
  loadLimits,
  type PasskeyChallengeResponse,
  type PasskeyListResponse,
  type PasskeySummary,
  type StepUpVerifyResponse,
  StepUpVerifyResponseSchema,
} from "@posthumous/contracts";
import { sql, withActor, type Tx } from "@posthumous/db";
import { auditAfterFailure, insertAuditOk } from "./audit";
import { ServiceError } from "./errors";
import { assertStepUpFresh, normaliseSessionFingerprint } from "./step-up";
import type { ServiceActor } from "./types";

/**
 * Passkeys (WebAuthn) as a second factor (ADR 0012, option B).
 *
 * The server owns the challenge, the relying-party identity and every decision. @simplewebauthn/server checks the
 * ceremony cryptographically. The database holds credentials and one-use challenges, and every write goes through a
 * security-definer function. A passkey assertion writes the same step-up grant as the emailed code, bound to the same
 * session, so privileged services need no change.
 */

export type RelyingParty = { rpId: string; rpName: string; origins: string[] };

/**
 * Reads the relying-party configuration. Returns null (passkeys unavailable, fail closed) when it is missing or does
 * not describe a valid origin set. Origins must be https, or http on localhost for development, and must belong to the
 * RP ID.
 */
export function relyingPartyFromEnv(env: Record<string, string | undefined> = process.env): RelyingParty | null {
  const rpId = env.WEBAUTHN_RP_ID?.trim().toLowerCase();
  const origins = (env.WEBAUTHN_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (!rpId || origins.length === 0 || /[/:]/.test(rpId)) return null;
  for (const raw of origins) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    const localDev = url.protocol === "http:" && url.hostname === "localhost";
    if (url.protocol !== "https:" && !localDev) return null;
    if (url.hostname !== rpId && !url.hostname.endsWith(`.${rpId}`) && !localDev) return null;
    if (url.pathname !== "/" || url.search || url.hash) return null;
  }
  return { rpId, rpName: env.WEBAUTHN_RP_NAME?.trim() || "Posthumous", origins: origins.map((o) => new URL(o).origin) };
}

function requireRelyingParty(): RelyingParty {
  const rp = relyingPartyFromEnv();
  if (!rp) throw new ServiceError("forbidden", "passkeys_unavailable");
  return rp;
}

/** WebAuthn user handle: the account UUID bytes. Opaque to authenticators; carries no personal data. */
function userHandle(accountId: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(16));
  bytes.set(Buffer.from(accountId.replace(/-/g, ""), "hex"));
  return bytes;
}

function credentialIdBytes(base64url: string): Buffer {
  return Buffer.from(base64url, "base64url");
}

/** Postgres raises these from the passkey functions; map them to service errors, anything else stays unexpected. */
function mapPasskeyDbError(err: unknown): never {
  const code = (err as { code?: string } | null)?.code;
  if (code === "22023") throw new ServiceError("invalid", "passkey_challenge_invalid");
  if (code === "P0002") throw new ServiceError("not_found", "passkey_not_found");
  throw err;
}

async function issueChallenge(
  tx: Tx,
  purpose: "REGISTER" | "ASSERT",
  challenge: string,
  fp: string | null,
): Promise<{ challengeId: string; expiresAt: Date }> {
  const res = await sql<{ challenge_id: string; expires_at: Date }>`
    select challenge_id, expires_at from app.issue_webauthn_challenge(${purpose}, ${challenge}, ${fp}::text)
  `.execute(tx);
  const row = res.rows[0];
  if (!row) throw new ServiceError("rate_limited", "passkey_rate_limited");
  return { challengeId: row.challenge_id, expiresAt: new Date(row.expires_at) };
}

export async function listPasskeys(actor: ServiceActor): Promise<PasskeyListResponse> {
  const available = relyingPartyFromEnv() !== null;
  const rows = await withActor(actor, (tx) =>
    tx
      .selectFrom("webauthn_credentials")
      .select(["id", "label", "created_at", "last_used_at"])
      .where("account_id", "=", actor.accountId)
      .where("revoked_at", "is", null)
      .orderBy("created_at", "asc")
      .execute(),
  );
  return PasskeyListResponseSchema.parse({
    available,
    passkeys: rows.map((r) => ({
      id: r.id,
      label: r.label,
      createdAt: new Date(r.created_at).toISOString(),
      lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
    })),
  });
}

/** Starts enrolment. Requires a fresh step-up, so a stolen session alone cannot add a second factor. */
export async function beginPasskeyRegistration(actor: ServiceActor): Promise<PasskeyChallengeResponse> {
  const rp = requireRelyingParty();
  const fp = normaliseSessionFingerprint(actor.sessionFingerprint);
  return withActor(actor, async (tx) => {
    await assertStepUpFresh(tx, actor.accountId, fp);
    const existing = await tx
      .selectFrom("webauthn_credentials")
      .select(["credential_id", "transports"])
      .where("account_id", "=", actor.accountId)
      .where("revoked_at", "is", null)
      .execute();
    const options = await generateRegistrationOptions({
      rpName: rp.rpName,
      rpID: rp.rpId,
      userName: "Posthumous account",
      userDisplayName: "Posthumous account",
      userID: userHandle(actor.accountId),
      attestationType: "none",
      excludeCredentials: existing.map((c) => ({
        id: Buffer.from(c.credential_id).toString("base64url"),
        transports: c.transports as AuthenticatorTransport[],
      })),
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    });
    const issued = await issueChallenge(tx, "REGISTER", options.challenge, fp);
    return PasskeyChallengeResponseSchema.parse({
      challengeId: issued.challengeId,
      expiresAt: issued.expiresAt.toISOString(),
      options: options as unknown as Record<string, unknown>,
    });
  });
}

/** Completes enrolment: verifies the attestation, then stores the credential and consumes the challenge atomically. */
export async function finishPasskeyRegistration(actor: ServiceActor, input: unknown): Promise<PasskeySummary> {
  const req = FinishPasskeyRegistrationRequestSchema.parse(input);
  const rp = requireRelyingParty();
  const fp = normaliseSessionFingerprint(actor.sessionFingerprint);
  const challenge = await withActor(actor, async (tx) => {
    await assertStepUpFresh(tx, actor.accountId, fp);
    const res = await sql<{ app_peek: string }>`select app.peek_webauthn_challenge(${req.challengeId}::uuid, 'REGISTER', ${fp}::text) as app_peek`
      .execute(tx)
      .catch(mapPasskeyDbError);
    return res.rows[0]!.app_peek;
  });

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: req.response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpId,
      requireUserVerification: true,
    });
  } catch {
    verification = null;
  }
  if (!verification?.verified || !verification.registrationInfo) {
    await auditAfterFailure(actor, {
      workspaceId: null,
      action: "passkey.enrol",
      targetType: "account",
      targetId: actor.accountId,
      reasonCode: "passkey_registration_failed",
      traceId: actor.traceId,
    }).catch(() => undefined);
    throw new ServiceError("invalid", "passkey_registration_failed");
  }
  const cred = verification.registrationInfo.credential;

  return withActor(actor, async (tx) => {
    await assertStepUpFresh(tx, actor.accountId, fp);
    await sql`select app.consume_webauthn_challenge(${req.challengeId}::uuid, 'REGISTER', ${fp}::text)`
      .execute(tx)
      .catch(mapPasskeyDbError);
    const label = req.label ?? "Passkey";
    const added = await sql<{ add_webauthn_credential: string }>`
      select app.add_webauthn_credential(
        ${credentialIdBytes(cred.id)}::bytea,
        ${Buffer.from(cred.publicKey)}::bytea,
        ${cred.transports ?? []}::text[],
        ${label}::text
      ) as add_webauthn_credential
    `.execute(tx);
    await insertAuditOk(tx, actor.accountId, {
      workspaceId: null,
      action: "passkey.enrol",
      targetType: "account",
      targetId: actor.accountId,
      traceId: actor.traceId,
    });
    const row = await tx
      .selectFrom("webauthn_credentials")
      .select(["id", "label", "created_at", "last_used_at"])
      .where("id", "=", added.rows[0]!.add_webauthn_credential)
      .executeTakeFirstOrThrow();
    return {
      id: row.id,
      label: row.label,
      createdAt: new Date(row.created_at).toISOString(),
      lastUsedAt: null,
    };
  });
}

/** Starts a step-up with a passkey. Offered only when the account has an active credential. */
export async function beginPasskeyStepUp(actor: ServiceActor): Promise<PasskeyChallengeResponse> {
  const rp = requireRelyingParty();
  const fp = normaliseSessionFingerprint(actor.sessionFingerprint);
  return withActor(actor, async (tx) => {
    const creds = await tx
      .selectFrom("webauthn_credentials")
      .select(["credential_id", "transports"])
      .where("account_id", "=", actor.accountId)
      .where("revoked_at", "is", null)
      .execute();
    if (creds.length === 0) throw new ServiceError("not_found", "passkey_not_enrolled");
    const options = await generateAuthenticationOptions({
      rpID: rp.rpId,
      allowCredentials: creds.map((c) => ({
        id: Buffer.from(c.credential_id).toString("base64url"),
        transports: c.transports as AuthenticatorTransport[],
      })),
      userVerification: "required",
    });
    const issued = await issueChallenge(tx, "ASSERT", options.challenge, fp);
    return PasskeyChallengeResponseSchema.parse({
      challengeId: issued.challengeId,
      expiresAt: issued.expiresAt.toISOString(),
      options: options as unknown as Record<string, unknown>,
    });
  });
}

/**
 * Verifies a passkey assertion and writes the step-up grant. The counter check and the challenge consumption happen
 * in the same transaction as the grant, so a rejected counter or a replayed challenge grants nothing.
 */
export async function finishPasskeyStepUp(actor: ServiceActor, input: unknown): Promise<StepUpVerifyResponse> {
  const req = FinishPasskeyStepUpRequestSchema.parse(input);
  const rp = requireRelyingParty();
  const fp = normaliseSessionFingerprint(actor.sessionFingerprint);
  const response = req.response as unknown as AuthenticationResponseJSON;
  const credentialId = typeof response.id === "string" ? response.id : null;
  if (!credentialId) throw new ServiceError("invalid", "passkey_response_invalid");

  const stored = await withActor(actor, async (tx) => {
    const row = await tx
      .selectFrom("webauthn_credentials")
      .select(["credential_id", "public_key", "counter", "transports"])
      .where("account_id", "=", actor.accountId)
      .where("credential_id", "=", credentialIdBytes(credentialId))
      .where("revoked_at", "is", null)
      .executeTakeFirst();
    if (!row) return null;
    const res = await sql<{ app_peek: string }>`select app.peek_webauthn_challenge(${req.challengeId}::uuid, 'ASSERT', ${fp}::text) as app_peek`
      .execute(tx)
      .catch(mapPasskeyDbError);
    return { row, challenge: res.rows[0]!.app_peek };
  });
  if (!stored) {
    await auditFailedAssertion(actor, "passkey_not_recognised");
    throw new ServiceError("invalid", "passkey_not_recognised");
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: stored.challenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpId,
      credential: {
        id: credentialId,
        publicKey: new Uint8Array(stored.row.public_key),
        counter: Number(stored.row.counter),
        transports: (stored.row.transports ?? []) as AuthenticatorTransport[],
      },
      requireUserVerification: true,
    });
  } catch {
    verification = null;
  }
  if (!verification?.verified) {
    await auditFailedAssertion(actor, "passkey_assertion_failed");
    throw new ServiceError("step_up_required", "step_up_required");
  }

  const windowMinutes = loadLimits().limits.step_up_window_minutes;
  const newCounter = verification.authenticationInfo.newCounter;
  const verifiedUntil = await withActor(actor, async (tx) => {
    const counterOk = await sql<{ ok: boolean }>`select app.record_webauthn_use(${credentialIdBytes(credentialId)}::bytea, ${newCounter}::bigint) as ok`
      .execute(tx);
    if (!counterOk.rows[0]?.ok) throw new ServiceError("step_up_required", "passkey_counter_rejected");
    const completed = await sql<{ complete_passkey_step_up: Date }>`
      select app.complete_passkey_step_up(${req.challengeId}::uuid, ${windowMinutes}::int, ${fp}::text) as complete_passkey_step_up
    `
      .execute(tx)
      .catch(mapPasskeyDbError);
    await insertAuditOk(tx, actor.accountId, {
      workspaceId: null,
      action: "step_up.passkey_verify",
      targetType: "account",
      targetId: actor.accountId,
      traceId: actor.traceId,
    });
    return new Date(completed.rows[0]!.complete_passkey_step_up);
  });
  return StepUpVerifyResponseSchema.parse({ verifiedUntil: verifiedUntil.toISOString(), requestId: randomUUID() });
}

async function auditFailedAssertion(actor: ServiceActor, reasonCode: string): Promise<void> {
  await auditAfterFailure(actor, {
    workspaceId: null,
    action: "step_up.passkey_verify",
    targetType: "account",
    targetId: actor.accountId,
    reasonCode,
    traceId: actor.traceId,
  }).catch(() => undefined);
}

/** Removes one of the account's passkeys. Requires a fresh step-up, like enrolment. */
export async function revokePasskey(actor: ServiceActor, passkeyId: string): Promise<void> {
  const id = UuidSchema.parse(passkeyId);
  const fp = normaliseSessionFingerprint(actor.sessionFingerprint);
  await withActor(actor, async (tx) => {
    await assertStepUpFresh(tx, actor.accountId, fp);
    await sql`select app.revoke_webauthn_credential(${id}::uuid)`.execute(tx).catch(mapPasskeyDbError);
    await insertAuditOk(tx, actor.accountId, {
      workspaceId: null,
      action: "passkey.revoke",
      targetType: "account",
      targetId: actor.accountId,
      traceId: actor.traceId,
    });
  });
}
