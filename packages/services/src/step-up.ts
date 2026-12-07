import { randomUUID } from "node:crypto";
import {
  StepUpRequestResponseSchema,
  StepUpVerifyResponseSchema,
  VerifyStepUpRequestSchema,
  loadLimits,
  type StepUpRequestResponse,
  type StepUpVerifyResponse,
} from "@posthumous/contracts";
import { hasStepUpSessionColumns, sql, withActor, type Tx } from "@posthumous/db";
import { auditAfterFailure, insertAuditDeny, insertAuditOk } from "./audit";
import { ServiceError } from "./errors";
import type { ServiceActor } from "./types";

/**
 * Email one-time-code step-up (B01.4 / X7).
 *
 * Neon Auth generates, emails and checks the six-digit code. This module owns the rules around it: rate limits,
 * attempt counting and the grant that privileged services check inside their own transaction. The database holds
 * challenge state and grants; the code itself never reaches this database or any log.
 */

export const STEP_UP_CODE_LENGTH = 6;
/** Mirrors `app.begin_step_up_attempt` and `app.open_step_up_challenge` in migration 0037. */
export const STEP_UP_MAX_ATTEMPTS = 5;
export const STEP_UP_CODES_PER_WINDOW = 3;
export const STEP_UP_CODE_TTL_MINUTES = 10;
export const STEP_UP_REQUEST_WINDOW_MINUTES = 15;

/** Adapter over the email-code provider. Production wires Neon Auth; tests install a mock. */
export interface StepUpSender {
  /** Sends a new code to the account's own email. Issuing a code replaces the previous one. */
  sendCode(email: string): Promise<void>;
  /** True when the code matches the newest code sent to this email and it is still valid. */
  checkCode(email: string, code: string): Promise<boolean>;
}

let sender: StepUpSender | undefined;

export function setStepUpSender(next: StepUpSender): void {
  sender = next;
}

/** Test-only: refuses to run outside the Vitest process, so production code cannot install a mock. */
export function setStepUpTestSender(mock: StepUpSender): void {
  if (!process.env.VITEST) throw new Error("test step-up sender is only available under Vitest");
  sender = mock;
}

function requireSender(): StepUpSender {
  if (!sender) throw new Error("step-up sender is not configured");
  return sender;
}

export function isStepUpCodeShape(code: string): boolean {
  return new RegExp(`^\\d{${STEP_UP_CODE_LENGTH}}$`).test(code);
}

export function stepUpAttemptsLeft(attemptsUsed: number): number {
  return Math.max(0, STEP_UP_MAX_ATTEMPTS - attemptsUsed);
}

const SESSION_FINGERPRINT_RE = /^[0-9a-f]{64}$/;

export function normaliseSessionFingerprint(value: string | null | undefined): string | null {
  if (value == null) return null;
  if (!SESSION_FINGERPRINT_RE.test(value)) {
    throw new ServiceError("invalid", "invalid_session_fingerprint");
  }
  return value;
}

/**
 * Called inside a privileged service's transaction. Reads the newest unexpired grant for this account from the
 * database; no caller-supplied timestamp is trusted.
 *
 * When migration 0042 (`session_fingerprint`) is present, grants are session-bound (B01.4): a grant issued in
 * Session A authorises only Session A, while callers without a session fingerprint match only unbound (`null`)
 * grants. On an unmigrated 0037 database this falls back cleanly to the account-scoped check.
 */
export async function assertStepUpFresh(
  tx: Tx,
  accountId: string,
  sessionFingerprint?: string | null,
): Promise<void> {
  const fp = normaliseSessionFingerprint(sessionFingerprint);
  const hasSessionCols = await hasStepUpSessionColumns(tx);
  let query = tx
    .selectFrom("step_up_grants")
    .select("expires_at")
    .where("account_id", "=", accountId)
    .where("expires_at", ">", sql<Date>`now()`);

  if (hasSessionCols) {
    query = fp ? query.where("session_fingerprint", "=", fp) : query.where("session_fingerprint", "is", null);
  }

  const grant = await query.orderBy("verified_at", "desc").limit(1).executeTakeFirst();
  if (!grant) throw new ServiceError("step_up_required", "step_up_required");
}

export async function requestStepUp(actor: ServiceActor): Promise<StepUpRequestResponse> {
  const fp = normaliseSessionFingerprint(actor.sessionFingerprint);
  const { email, expiresAt } = await withActor(actor, async (tx) => {
    const hasSessionCols = await hasStepUpSessionColumns(tx);
    const opened = hasSessionCols
      ? await sql<{ open_step_up_challenge: Date | null }>`
          select app.open_step_up_challenge(${fp}::text) as open_step_up_challenge
        `.execute(tx)
      : await sql<{ open_step_up_challenge: Date | null }>`
          select app.open_step_up_challenge() as open_step_up_challenge
        `.execute(tx);
    const expires = opened.rows[0]?.open_step_up_challenge ?? null;
    if (!expires) {
      await insertAuditDeny(tx, actor.accountId, {
        workspaceId: null,
        action: "step_up.request",
        targetType: "account",
        targetId: actor.accountId,
        reasonCode: "step_up_rate_limited",
        traceId: actor.traceId,
      });
      throw new ServiceError("rate_limited", "step_up_rate_limited");
    }
    const account = await tx.selectFrom("accounts").select("email").where("id", "=", actor.accountId).executeTakeFirst();
    if (!account?.email) throw new ServiceError("invalid", "step_up_no_email");
    // Audit metadata only: never log the email address or the six-digit code (invariant 7).
    await insertAuditOk(tx, actor.accountId, {
      workspaceId: null,
      action: "step_up.request",
      targetType: "account",
      targetId: actor.accountId,
      traceId: actor.traceId,
    });
    return { email: account.email, expiresAt: new Date(expires) };
  });
  await requireSender().sendCode(email);
  return StepUpRequestResponseSchema.parse({
    expiresAt: expiresAt.toISOString(),
    codeLength: STEP_UP_CODE_LENGTH,
    requestId: randomUUID(),
  });
}

export async function verifyStepUp(actor: ServiceActor, input: unknown): Promise<StepUpVerifyResponse> {
  const { code } = VerifyStepUpRequestSchema.parse(input);
  const fp = normaliseSessionFingerprint(actor.sessionFingerprint);

  // The attempt is committed before the code is checked, so a burst of parallel guesses cannot overrun the limit.
  const open = await withActor(actor, async (tx) => {
    const hasSessionCols = await hasStepUpSessionColumns(tx);
    if (hasSessionCols) {
      // Fail closed before reserving an attempt if the newest open challenge is bound to a different session (B01.4).
      const current = await tx
        .selectFrom("step_up_challenges")
        .select(["id", "session_fingerprint"])
        .where("account_id", "=", actor.accountId)
        .where("consumed_at", "is", null)
        .where("expires_at", ">", sql<Date>`now()`)
        .orderBy("created_at", "desc")
        .limit(1)
        .executeTakeFirst();
      if (current?.session_fingerprint && current.session_fingerprint !== fp) {
        return { sessionMismatch: true as const };
      }
    }
    const reserved = await sql<{
      r_challenge_id: string | null;
      r_email: string | null;
      r_attempts: number;
      r_locked: boolean;
    }>`select * from app.begin_step_up_attempt()`.execute(tx);
    const row = reserved.rows[0] ?? null;
    return row ? { sessionMismatch: false as const, row } : null;
  });
  if (open?.sessionMismatch || !open?.row?.r_challenge_id) {
    await auditAfterFailure(actor, {
      workspaceId: null,
      action: "step_up.verify",
      targetType: "account",
      targetId: actor.accountId,
      reasonCode: "step_up_required",
      traceId: actor.traceId,
    }).catch(() => undefined);
    throw new ServiceError("step_up_required", "step_up_required");
  }
  const attempt = open.row;
  if (attempt.r_locked) {
    await auditAfterFailure(actor, {
      workspaceId: null,
      action: "step_up.verify",
      targetType: "account",
      targetId: actor.accountId,
      reasonCode: "step_up_locked",
      traceId: actor.traceId,
    }).catch(() => undefined);
    throw new ServiceError("rate_limited", "step_up_locked");
  }
  if (!attempt.r_email) throw new ServiceError("invalid", "step_up_no_email");

  const valid = await requireSender().checkCode(attempt.r_email, code);
  if (!valid) {
    await auditAfterFailure(actor, {
      workspaceId: null,
      action: "step_up.verify",
      targetType: "account",
      targetId: actor.accountId,
      reasonCode: "step_up_code_invalid",
      traceId: actor.traceId,
    }).catch(() => undefined);
    throw new ServiceError("invalid", "step_up_code_invalid", [`attempts_left:${stepUpAttemptsLeft(attempt.r_attempts)}`]);
  }

  const windowMinutes = loadLimits().limits.step_up_window_minutes;
  let verifiedUntil: Date;
  try {
    verifiedUntil = await withActor(actor, async (tx) => {
      const hasSessionCols = await hasStepUpSessionColumns(tx);
      const completed = hasSessionCols
        ? await sql<{ complete_step_up: Date }>`
            select app.complete_step_up(${attempt.r_challenge_id}::uuid, ${windowMinutes}::int, ${fp}::text) as complete_step_up
          `.execute(tx)
        : await sql<{ complete_step_up: Date }>`
            select app.complete_step_up(${attempt.r_challenge_id}::uuid, ${windowMinutes}::int) as complete_step_up
          `.execute(tx);
      await insertAuditOk(tx, actor.accountId, {
        workspaceId: null,
        action: "step_up.verify",
        targetType: "account",
        targetId: actor.accountId,
        traceId: actor.traceId,
      });
      return new Date(completed.rows[0]!.complete_step_up);
    });
  } catch {
    // Superseded by a newer code, bound to a different session, or expired while checking: ask for a new code.
    throw new ServiceError("step_up_required", "step_up_required");
  }
  return StepUpVerifyResponseSchema.parse({ verifiedUntil: verifiedUntil.toISOString(), requestId: randomUUID() });
}
