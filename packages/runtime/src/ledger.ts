/**
 * Durable turn ledger (Prophet runtime port). Invariants:
 * - one turn per (session, request_id); the same id with a different body is a conflict, never a second run;
 * - a DONE step is never re-executed; a STARTED non-idempotent step becomes OUTCOME_UNKNOWN instead of retrying;
 * - every write after a model call re-checks the Postgres fence under a row lock, so a stale worker writes nothing;
 * - commit re-checks generation, cancellation and the live policy epoch in the same transaction as the events.
 */
import { sql, type Tx } from "@posthumous/db";
import { canonicalJson, hashJson } from "./canonical";
import type { Lease, LeaseStore } from "./lease";
import { slideSessionExpiry } from "./session-slide";

const SESSION_SLIDE_MINUTES = 30;

export type Run = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

export class TurnConflict extends Error { override name = "TurnConflict"; }
export class SessionUnavailable extends Error { override name = "SessionUnavailable"; }
export class LeaseHeld extends Error { override name = "LeaseHeld"; }
export class LeaseLost extends Error { override name = "LeaseLost"; }
export class TurnCancelled extends Error { override name = "TurnCancelled"; }
export class OutcomeUnknown extends Error { override name = "OutcomeUnknown"; }
export class ReplayMismatch extends Error { override name = "ReplayMismatch"; }
export class TurnNotProcessing extends Error { override name = "TurnNotProcessing"; }
/** The actor can no longer see the turn (membership, grant or audience revoked); nothing was written. */
export class AccessRevoked extends Error { override name = "AccessRevoked"; }

export type Mode = "ARCHIVE" | "PREVIEW" | "MEMORIAL_TEXT" | "MEMORIAL_VOICE" | "MEMORIAL_VIDEO";
export type EffectiveMode = Mode | "NEUTRAL";

export async function openSession(tx: Tx, input: {
  workspaceId: string; subjectId: string; viewerId: string; snapshotId?: string | null;
  requestedMode: Mode; effectiveMode: EffectiveMode; ttlMinutes: number;
  /** The listener is shown that unanswered and flagged questions may reach the keeper. */
  keeperNotice?: boolean;
}) {
  const epoch = await lockEpoch(tx, input.subjectId);
  return tx.insertInto("sessions").values({
    workspace_id: input.workspaceId, subject_id: input.subjectId, viewer_id: input.viewerId,
    snapshot_id: input.snapshotId ?? null, policy_epoch: epoch,
    requested_mode: input.requestedMode, effective_mode: input.effectiveMode,
    expires_at: new Date(Date.now() + input.ttlMinutes * 60_000),
    keeper_notice: input.keeperNotice === true,
    // Memory across visits is the listener's own choice, carried from their latest visit to this memorial.
    remember: sql<boolean>`coalesce((select s.remember from sessions s where s.viewer_id = ${input.viewerId} and s.subject_id = ${input.subjectId} order by s.created_at desc limit 1), false)`,
  }).returningAll().executeTakeFirstOrThrow();
}

async function lockEpoch(tx: Tx, subjectId: string): Promise<number> {
  const r = await sql<{ e: number }>`select app.lock_subject_epoch(${subjectId}) as e`.execute(tx);
  return Number(r.rows[0]!.e);
}

/** Accept a user send. Same request id + same body returns the stored turn (replay); a different body is a conflict. */
export async function acceptTurn(tx: Tx, input: { sessionId: string; requestId: string; body: unknown; inputText?: string | null }) {
  const requestSha = hashJson(input.body);
  // Lock order everywhere is subject epoch -> session -> turn, matching the revocation triggers.
  const peek = await tx.selectFrom("sessions").select("subject_id").where("id", "=", input.sessionId).executeTakeFirst();
  if (!peek) throw new SessionUnavailable("session not found");
  const epoch = await lockEpoch(tx, peek.subject_id);
  const session = await tx.selectFrom("sessions").selectAll().where("id", "=", input.sessionId).forUpdate().executeTakeFirst();
  if (!session) throw new SessionUnavailable("session not found");

  const existing = await tx.selectFrom("turns").selectAll()
    .where("session_id", "=", input.sessionId).where("request_id", "=", input.requestId).executeTakeFirst();
  if (existing) {
    if (existing.request_sha256 !== requestSha) throw new TurnConflict("request id reused with a different body");
    return { turn: existing, replay: true as const };
  }
  if (session.state !== "ACTIVE" || session.expires_at.getTime() <= Date.now()) throw new SessionUnavailable(`session ${session.state.toLowerCase()}`);
  await tx
    .updateTable("sessions")
    .set({ expires_at: slideSessionExpiry(Date.now(), SESSION_SLIDE_MINUTES) })
    .where("id", "=", session.id)
    .execute();

  const { next } = await tx.selectFrom("turns").select(sql<number>`coalesce(max(seq), 0) + 1`.as("next"))
    .where("session_id", "=", input.sessionId).executeTakeFirstOrThrow();
  const turn = await tx.insertInto("turns").values({
    workspace_id: session.workspace_id, session_id: session.id, seq: Number(next), request_id: input.requestId,
    request_sha256: requestSha, generation_id: session.generation_id, input_text: input.inputText ?? null, policy_epoch: epoch,
  }).returningAll().executeTakeFirstOrThrow();
  return { turn, replay: false as const };
}

const CLAIM_TTL_MS = 60_000;

export type TurnClaim = { turnId: string; fence: number; lease: Lease };

/**
 * The turn lease, or a fence-only stand-in when Redis itself fails (quota spent, outage). Null means another worker holds it.
 * The lease only saves duplicate work; the Postgres fence is what stops a stale worker writing, so a turn can go on without Redis.
 */
async function leaseOrFence(leases: LeaseStore, turnId: string, ttlMs: number): Promise<Lease | null> {
  try {
    return await leases.acquire(`turn:${turnId}`, ttlMs);
  } catch (err) {
    console.error("redis_fallback", { store: "turn_lease", name: err instanceof Error ? err.name : "unknown" });
    return { key: `turn:${turnId}`, token: "", ttlMs, fenceOnly: true };
  }
}

/** True while the ledger shows a step of this turn within `ttlMs`: without Redis, this is the sign that a worker has it. */
const recentStep = (turnId: string, ttlMs: number) => sql<boolean>`exists (
  select 1 from turn_steps s where s.turn_id = ${turnId}
    and greatest(s.started_at, coalesce(s.finished_at, s.started_at)) > now() - ${ttlMs}::int * interval '1 millisecond')`;

/** Take the turn lease and advance the fence. Only the holder of the newest fence can write. */
export async function claimTurn(run: Run, leases: LeaseStore, turnId: string, ttlMs = CLAIM_TTL_MS): Promise<TurnClaim> {
  const lease = await leaseOrFence(leases, turnId, ttlMs);
  if (!lease) throw new LeaseHeld("turn is being processed by another worker");
  let row: { fence: number | string | bigint } | undefined;
  try {
    if (lease.fenceOnly && (await run((tx) => tx.selectNoFrom(recentStep(turnId, ttlMs).as("busy")).executeTakeFirstOrThrow())).busy) {
      throw new LeaseHeld("turn is being processed by another worker");
    }
    row = await run((tx) => tx.updateTable("turns").set({ fence: sql`fence + 1` })
      .where("id", "=", turnId).where("state", "=", "PROCESSING").returning("fence").executeTakeFirst());
  } catch (err) {
    await leases.release(lease).catch(() => undefined);
    throw err;
  }
  if (!row) {
    await leases.release(lease).catch(() => undefined);
    throw new TurnNotProcessing("turn is not processing");
  }
  return { turnId, fence: Number(row.fence), lease };
}

async function lockFence(tx: Tx, claim: TurnClaim) {
  const turn = await tx.selectFrom("turns").select(["fence", "state", "cancel_requested", "workspace_id"])
    .where("id", "=", claim.turnId).forUpdate().executeTakeFirst();
  if (!turn) throw new AccessRevoked("turn is no longer visible to this actor");
  if (Number(turn.fence) !== claim.fence) throw new LeaseLost("fence moved");
  return turn;
}

export type StepSpec = { stepIdx: number; task: string; idempotent: boolean; config: unknown; inputManifest?: unknown };

/**
 * Run one pipeline step at most once to completion. `fn` must return plain JSON; its value is the replay source.
 */
export async function runStep<T>(run: Run, claim: TurnClaim, spec: StepSpec, fn: () => Promise<T>): Promise<T> {
  const configSha = hashJson(spec.config);
  const inputSha = spec.inputManifest === undefined ? null : hashJson(spec.inputManifest);

  const pre = await run(async (tx) => {
    const turn = await lockFence(tx, claim);
    if (turn.cancel_requested) return { kind: "cancelled" as const };
    const step = await tx.selectFrom("turn_steps").selectAll()
      .where("turn_id", "=", claim.turnId).where("step_idx", "=", spec.stepIdx).executeTakeFirst();
    if (step) {
      if (step.task !== spec.task) return { kind: "mismatch" as const };
      if (step.status === "DONE") return { kind: "done" as const, output: step.output_json as T };
      if (step.status === "OUTCOME_UNKNOWN") return { kind: "unknown" as const };
      if (step.status === "STARTED" && !step.idempotent) {
        await tx.updateTable("turn_steps").set({ status: "OUTCOME_UNKNOWN", finished_at: new Date() })
          .where("turn_id", "=", claim.turnId).where("step_idx", "=", spec.stepIdx).execute();
        await tx.updateTable("turns").set({ state: "OUTCOME_UNKNOWN", error_code: "outcome_unknown" }).where("id", "=", claim.turnId).execute();
        return { kind: "unknown" as const };
      }
      await tx.updateTable("turn_steps").set({ status: "STARTED", started_at: new Date(), config_sha256: configSha, input_manifest_sha256: inputSha })
        .where("turn_id", "=", claim.turnId).where("step_idx", "=", spec.stepIdx).execute();
    } else {
      await tx.insertInto("turn_steps").values({
        turn_id: claim.turnId, step_idx: spec.stepIdx, workspace_id: turn.workspace_id, task: spec.task,
        status: "STARTED", idempotent: spec.idempotent, config_sha256: configSha, input_manifest_sha256: inputSha,
      }).execute();
    }
    return { kind: "run" as const };
  });

  switch (pre.kind) {
    case "done": return pre.output;
    case "cancelled": throw new TurnCancelled("turn cancelled");
    case "mismatch": throw new ReplayMismatch(`step ${spec.stepIdx} recorded a different task`);
    case "unknown": throw new OutcomeUnknown(`step ${spec.stepIdx} may have run; not repeating it`);
  }

  const output = await fn();
  const json = JSON.parse(canonicalJson(output)) as T;

  return run(async (tx) => {
    await lockFence(tx, claim);
    if (await markStepDone(tx, claim.turnId, spec.stepIdx, json)) return json;
    const first = await tx.selectFrom("turn_steps").select("output_json")
      .where("turn_id", "=", claim.turnId).where("step_idx", "=", spec.stepIdx).executeTakeFirstOrThrow();
    return first.output_json as T;
  });
}

/**
 * Store a step's output once. Returns true when this call wrote it. The statement returns the step index, never
 * `output_json`: the caller already holds the value, and returning the document sent it back out of the database
 * on every step of every turn.
 */
export async function markStepDone(tx: Tx, turnId: string, stepIdx: number, output: unknown): Promise<boolean> {
  const done = await tx.updateTable("turn_steps").set({ status: "DONE", output_json: JSON.stringify(output), finished_at: new Date() })
    .where("turn_id", "=", turnId).where("step_idx", "=", stepIdx).where("status", "<>", "DONE")
    .returning("step_idx").executeTakeFirst();
  return done !== undefined;
}

export async function failStep(run: Run, claim: TurnClaim, stepIdx: number): Promise<void> {
  await run(async (tx) => {
    await lockFence(tx, claim);
    await tx.updateTable("turn_steps").set({ status: "FAILED", finished_at: new Date() })
      .where("turn_id", "=", claim.turnId).where("step_idx", "=", stepIdx).where("status", "=", "STARTED").execute();
  });
}

export type SessionEvent = { kind: string; payload: Record<string, unknown> };
export type CommitResult =
  | { status: "committed"; seqs: number[] }
  | { status: "cancelled" | "stale_generation" | "stale_epoch" };

/** Commit the verified result. Generation, cancellation and live epoch are checked in the same transaction. */
export async function commitTurn(run: Run, claim: TurnClaim, result: {
  envelope: unknown; responseClass: "ANSWER" | "PARTIAL" | "ABSTAIN" | "BLOCK" | "ORIGINAL_PLAYBACK" | "NEUTRAL" | "CLARIFY";
  evidenceManifest: unknown[]; stageTimings?: Record<string, number>; events: SessionEvent[];
  /** The stories did not hold the answer and the listener was told the keeper may see such questions. */
  shownToKeeper?: boolean;
  outbox?: { eventType: string; payload: Record<string, unknown> }[];
}): Promise<CommitResult> {
  return run(async (tx) => {
    const peek = await tx.selectFrom("turns").innerJoin("sessions", "sessions.id", "turns.session_id")
      .select("sessions.subject_id").where("turns.id", "=", claim.turnId).executeTakeFirst();
    if (!peek) throw new AccessRevoked("turn is no longer visible to this actor");
    const epoch = await lockEpoch(tx, peek.subject_id);
    const turn = await lockFence(tx, claim);
    if (turn.state !== "PROCESSING") throw new TurnNotProcessing(`turn is ${turn.state}`);
    const full = await tx.selectFrom("turns").selectAll().where("id", "=", claim.turnId).executeTakeFirstOrThrow();
    const session = await tx.selectFrom("sessions").select(["generation_id", "subject_id", "id"]).where("id", "=", full.session_id).executeTakeFirst();
    if (!session) throw new AccessRevoked("session is no longer visible to this actor");

    const close = async (state: "CANCELLED" | "FAILED", code: string, status: "cancelled" | "stale_generation" | "stale_epoch") => {
      await tx.updateTable("turns").set({ state, error_code: code }).where("id", "=", claim.turnId).execute();
      return { status } as CommitResult;
    };
    if (turn.cancel_requested) return close("CANCELLED", "cancelled", "cancelled");
    if (session.generation_id !== full.generation_id) return close("CANCELLED", "stale_generation", "stale_generation");
    if (epoch !== Number(full.policy_epoch)) return close("FAILED", "stale_epoch", "stale_epoch");

    await tx.updateTable("turns").set({
      state: "COMMITTED", committed_at: new Date(), output_envelope: canonicalJson(result.envelope),
      response_class: result.responseClass, evidence_manifest: canonicalJson(result.evidenceManifest),
      stage_timings: canonicalJson(result.stageTimings ?? {}),
      ...(result.shownToKeeper ? { shown_to_keeper: true } : {}),
    }).where("id", "=", claim.turnId).execute();

    const seqs: number[] = [];
    for (const ev of result.events) {
      seqs.push(await appendEvent(tx, session.id, full.workspace_id, claim.turnId, ev, epoch, full.generation_id));
    }
    for (const o of result.outbox ?? []) {
      await tx.insertInto("outbox").values({
        workspace_id: full.workspace_id, aggregate_type: "turn", aggregate_id: claim.turnId,
        event_type: o.eventType, payload: canonicalJson({ ...o.payload, policy_epoch: epoch, generation_id: full.generation_id }),
      }).execute();
    }
    return { status: "committed", seqs };
  });
}

async function appendEvent(tx: Tx, sessionId: string, workspaceId: string, turnId: string | null, ev: SessionEvent, epoch: number, generation: number) {
  const r = await sql<{ seq: number }>`select app.next_session_seq(${sessionId}) as seq`.execute(tx);
  const seq = Number(r.rows[0]!.seq);
  await tx.insertInto("session_events").values({
    session_id: sessionId, seq, workspace_id: workspaceId, turn_id: turnId, kind: ev.kind,
    payload: canonicalJson(ev.payload), policy_epoch: epoch, generation_id: generation,
  }).execute();
  return seq;
}

/** Barge-in / interrupt: advance the generation and flag in-flight turns. Late frames of the old generation are dropped. */
export async function interruptSession(run: Run, sessionId: string): Promise<number> {
  return run(async (tx) => {
    const s = await tx.updateTable("sessions").set({ generation_id: sql`generation_id + 1` })
      .where("id", "=", sessionId).returning(["generation_id", "workspace_id", "policy_epoch"]).executeTakeFirstOrThrow();
    await tx.updateTable("turns").set({ cancel_requested: true }).where("session_id", "=", sessionId).where("state", "=", "PROCESSING").execute();
    await appendEvent(tx, sessionId, s.workspace_id, null, { kind: "session.interrupted", payload: {} }, Number(s.policy_epoch), s.generation_id);
    return s.generation_id;
  });
}

/** Cancel a turn. If no worker holds the lease, close it now; otherwise the holder closes it at its next check. */
export async function cancelTurn(run: Run, leases: LeaseStore, turnId: string): Promise<"cancelled" | "cancelling" | "not_processing"> {
  const flagged = await run((tx) => tx.updateTable("turns").set({ cancel_requested: true })
    .where("id", "=", turnId).where("state", "=", "PROCESSING").returning("id").executeTakeFirst());
  if (!flagged) return "not_processing";
  const lease = await leaseOrFence(leases, turnId, 10_000);
  if (!lease) return "cancelling";
  // Without Redis, a recent step means a worker has the turn; it sees the flag at its next check.
  if (lease.fenceOnly && (await run((tx) => tx.selectNoFrom(recentStep(turnId, CLAIM_TTL_MS).as("busy")).executeTakeFirstOrThrow())).busy) {
    return "cancelling";
  }
  try {
    await run(async (tx) => {
      await tx.updateTable("turns").set({ state: "CANCELLED", error_code: "cancelled", fence: sql`fence + 1` })
        .where("id", "=", turnId).where("state", "=", "PROCESSING").execute();
      await tx.updateTable("turn_steps").set({ status: "FAILED", finished_at: new Date() })
        .where("turn_id", "=", turnId).where("status", "=", "STARTED").execute();
    });
  } finally {
    await leases.release(lease).catch(() => undefined);
  }
  return "cancelled";
}

export async function eventsAfter(tx: Tx, sessionId: string, afterSeq: number, limit = 100) {
  return tx.selectFrom("session_events").selectAll()
    .where("session_id", "=", sessionId).where("seq", ">", afterSeq).orderBy("seq").limit(limit).execute();
}
