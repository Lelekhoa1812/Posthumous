import {
  EMBED_MS,
  PLAN_MS,
  ConversationUnavailable,
  classify,
  extractQuery,
  historyBlock,
  loadApprovedStyle,
  planAnswer,
  reviewBlock,
  translateQuote, triageTurn,
  composeSocialReply, composeGapLine, composeAnswer, clarifyQuestion, readChoice,
  readCommitted,
  relativeRequest,
  retrieve,
  runTurn,
  startConversation,
  type HeardSpan,
  type OutputLine,
  type RetrieveFn,
  suggestFromTitles,
  jevShadowConfig,
  startJevShadow,
  type NarratorOutcome,
} from "@posthumous/answer";
import {
  TALK_RESTORE_LIMIT,
  TalkAnswerViewSchema,
  TalkGateSchema,
  TalkLineSchema,
  TalkOpenRequestSchema,
  TalkOpenResponseSchema,
  TalkRestoredTurnSchema,
  TalkSourceDetailSchema,
  TalkTranscriptSchema,
  TalkTurnRequestSchema,
  UuidSchema,
  loadLimits,
  type AnswerEnvelope,
  type TalkAnswerView,
  type TalkGate,
  type TalkLine,
  type TalkOpenResponse,
  type TalkOriginalClip,
  type TalkRestoredTurn,
  type TalkSourceDetail,
  type TalkSuggestionView,
  type TalkTranscript,
} from "@posthumous/contracts";
import { z } from "zod";
import { sql, withActor, type Tx } from "@posthumous/db";
import { DEFAULT_EMBEDDING_MODEL_ID, type StyleProfile } from "@posthumous/memory";
import { createRouter, embed, liveStateStore, type Router, type RouterStateStore } from "@posthumous/router";
import {
  AccessRevoked,
  LeaseHeld,
  LeaseStore,
  OutcomeUnknown,
  ReplayMismatch,
  SessionUnavailable,
  TurnConflict,
  cancelTurn,
  interruptSession,
  type Run,
} from "@posthumous/runtime";
import { redisKeyNamespace } from "@posthumous/store-scope";
import {
  liveKeyStateStore,
  type KeyStateStore,
  VoiceError,
  createTranscriber,
  type Transcriber,
  type UsageEvent,
  type UsageSink,
  type VoiceDeps,
} from "@posthumous/voice";
import { audioBlocked, restrictedAudioRanges } from "./restricted-audio";
import { inspectTalkAudio } from "./talk-audio";
import { talkAccess } from "./talk-access";
import { talkRetrieveMs } from "./talk-retrieve-ms";
import { consumePrefetchedTalkContext, normalisePrefetchText, prefetchTalkContext, type TalkPrefetchResponse, type WarmTalkContext } from "./talk-prefetch";
import { awaitSpeculation, cancelSpeculativePlan, startSpeculativePlan, takeSpeculativePlan } from "./talk-speculate";
import {
  buildOriginalClipView,
  buildTalkLine,
  matchSpeech,
  parseStoredSpeech,
  resolveCitation,
  segmentSpanInUnit,
  storyCitationKey,
  storyDate,
  citationStoryId,
  citationStoryText,
  storyLabel,
  spanExcerpt,
  storyWindow,
  toTalkView,
  type StoredSpeech,
  type TalkEvidence,
  type TalkSpeechLine,
} from "./talk-view";
import { activeFishVoice, memorialVoicePermitted } from "./talk-voice-access";
import { ServiceError } from "./errors";
import type { ServiceActor } from "./types";

/** A viewer's recent turns for one subject. Production counts the turns table. Tests inject a named mock. */
export type TurnWindowStore = {
  countSince(key: { viewerId: string; subjectId: string }, sinceMs: number): Promise<number>;
};

type TalkRuntime = {
  router?: Router;
  embedQuery?: (text: string, opts: { signal?: AbortSignal; deadlineMs: number; modelId?: string }) => Promise<number[] | null>;
  retrieve?: RetrieveFn;
  loadStyle?: (tx: Tx, ref: { subjectId: string; personaVersionId: string }) => Promise<StyleProfile | null>;
  transcriber?: Transcriber;
  leases?: LeaseStore;
  turnWindow?: TurnWindowStore;
};

let runtime: TalkRuntime = {};
let sharedRouter: Router | null = null;
let sharedStore: RouterStateStore | null = null;
let sharedLeases: LeaseStore | null = null;
let sharedKeys: KeyStateStore | null = null;

/** Tests inject a named fake router. Production rejects mock adapters (Invariant 8). */
export function configureTalkRuntimeForTests(next: TalkRuntime): void {
  if (!process.env.VITEST || process.env.NODE_ENV === "production") {
    throw new Error("mock adapters are rejected outside tests");
  }
  runtime = next;
  sharedRouter = null;
}

function rejectMock(): void {
  if (
    process.env.NODE_ENV === "production" &&
    (runtime.router ||
      runtime.embedQuery ||
      runtime.retrieve ||
      runtime.loadStyle ||
      runtime.transcriber ||
      runtime.leases ||
      runtime.turnWindow)
  ) {
    throw new Error("mock adapters are rejected");
  }
}

function stateStore(): RouterStateStore {
  sharedStore ??= liveStateStore(redisKeyNamespace());
  return sharedStore;
}

function talkRouter(): Router {
  rejectMock();
  if (runtime.router) return runtime.router;
  const env = process.env as Record<string, string>;
  sharedRouter ??= createRouter({ store: stateStore(), env });
  return sharedRouter;
}

async function embedQuery(text: string, opts: { signal?: AbortSignal; deadlineMs: number; modelId?: string }): Promise<number[] | null> {
  rejectMock();
  if (runtime.embedQuery) return runtime.embedQuery(text, opts);
  try {
    const result = await embed(
      { store: stateStore(), env: process.env as Record<string, string> },
      {
        modelId: opts.modelId ?? DEFAULT_EMBEDDING_MODEL_ID,
        inputs: [text],
        inputType: "query",
        signal: opts.signal,
        deadlineMs: opts.deadlineMs,
      },
    );
    return result.vectors[0] ?? null;
  } catch {
    return null;
  }
}

function liveRetrieve(): RetrieveFn {
  rejectMock();
  return runtime.retrieve ?? retrieve;
}

function liveLoadStyle(): (tx: Tx, ref: { subjectId: string; personaVersionId: string }) => Promise<StyleProfile | null> {
  rejectMock();
  return runtime.loadStyle ?? loadApprovedStyle;
}

function leaseStore(): LeaseStore {
  rejectMock();
  if (runtime.leases) return runtime.leases;
  sharedLeases ??= LeaseStore.fromEnv("talk:");
  return sharedLeases;
}

function actorRun(actor: ServiceActor): Run {
  return (fn) => withActor(actor, fn);
}

const TURN_CODES = new Set([
  "talk_closed",
  "talk_unpublished",
  "talk_unavailable",
  "session_not_found",
  "story_not_found",
  "turn_cancelled",
  "invalid_view",
  "invalid_span",
  "audio_type",
  "audio_too_large",
  "audio_too_long",
  "audio_too_short",
  "audio_duration_unknown",
  "empty_transcript",
  "transcript_unavailable",
  "request_conflict",
  "rate_limited",
  "session_unavailable",
  "turn_busy",
  "turn_unknown",
  "access_revoked",
  "turn_failed",
]);

/** Stable code for a stream. Never a stack, a prompt, or model text. */
export function talkErrorCode(err: unknown): string {
  if (err instanceof ServiceError) return TURN_CODES.has(err.message) ? err.message : "turn_failed";
  if (err instanceof ConversationUnavailable) return "talk_unavailable";
  if (err instanceof TurnConflict || err instanceof ReplayMismatch) return "request_conflict";
  if (err instanceof SessionUnavailable) return "session_unavailable";
  if (err instanceof LeaseHeld) return "turn_busy";
  if (err instanceof OutcomeUnknown) return "turn_unknown";
  if (err instanceof AccessRevoked) return "access_revoked";
  return "turn_failed";
}

export type SessionRow = { id: string; subject_id: string; snapshot_id: string; workspace_id: string };

export async function loadSession(actor: ServiceActor, sessionId: string): Promise<SessionRow> {
  const id = UuidSchema.parse(sessionId);
  const row = await withActor(actor, (tx) =>
    tx
      .selectFrom("sessions")
      .select(["id", "subject_id", "snapshot_id", "workspace_id"])
      .where("id", "=", id)
      .executeTakeFirst(),
  );
  if (!row?.snapshot_id) throw new ServiceError("not_found", "session_not_found");
  return { id: row.id, subject_id: row.subject_id, snapshot_id: row.snapshot_id, workspace_id: row.workspace_id };
}

export { talkRetrieveMs } from "./talk-retrieve-ms";

export async function getTalkGate(actor: ServiceActor, input: { subjectId: string }): Promise<TalkGate> {
  const subjectId = UuidSchema.parse(input.subjectId);
  return withActor(actor, async (tx) => {
    const subject = await tx
      .selectFrom("subjects")
      .select(["id", "workspace_id", "display_name", "active_snapshot_id", "lifecycle_state"])
      .where("id", "=", subjectId)
      .executeTakeFirst();
    if (!subject) throw new ServiceError("not_found", "subject_not_found");
    const [roles, grants, published] = await Promise.all([
      tx
        .selectFrom("memberships")
        .select("role")
        .where("account_id", "=", actor.accountId)
        .where("workspace_id", "=", subject.workspace_id)
        .where((eb) => eb.or([eb("subject_id", "is", null), eb("subject_id", "=", subjectId)]))
        .where("status", "=", "ACTIVE")
        .where("revoked_at", "is", null)
        .execute(),
      tx
        .selectFrom("grants")
        .select(["action", "revoked_at", "valid_from", "expires_at"])
        .where("grantee_account_id", "=", actor.accountId)
        .where("subject_id", "=", subjectId)
        .execute(),
      readPublished(tx, subject.active_snapshot_id),
    ]);
    const state = talkAccess({
      roles: roles.map((row) => row.role),
      grants: grants.map((row) => ({
        action: row.action,
        revokedAt: row.revoked_at,
        validFrom: row.valid_from,
        expiresAt: row.expires_at,
      })),
      now: new Date(),
      published,
      lifecycleState: subject.lifecycle_state,
    });
    return TalkGateSchema.parse({ state, subjectId, displayName: subject.display_name });
  });
}

async function readPublished(tx: Tx, snapshotId: string | null): Promise<boolean> {
  if (!snapshotId) return false;
  const snap = await tx.selectFrom("snapshots").select("status").where("id", "=", snapshotId).executeTakeFirst();
  return snap?.status === "PUBLISHED";
}

/** An open session for this viewer and subject on the live snapshot. Reused so a reload or a double mount adds no row. */
async function reusableSession(actor: ServiceActor, subjectId: string, snapshotId: string): Promise<string | null> {
  const row = await withActor(actor, (tx) =>
    tx
      .selectFrom("sessions")
      .select("id")
      .where("viewer_id", "=", actor.accountId)
      .where("subject_id", "=", subjectId)
      .where("snapshot_id", "=", snapshotId)
      .where("state", "=", "ACTIVE")
      .where("expires_at", ">", new Date())
      .orderBy("created_at", "desc")
      .executeTakeFirst(),
  );
  return row?.id ?? null;
}

export async function openTalk(actor: ServiceActor, subjectId: string, input: unknown): Promise<TalkOpenResponse> {
  const validated = TalkOpenRequestSchema.parse(input);
  const gate = await getTalkGate(actor, { subjectId });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");
  // Voice is offered only when the listener may hear it and the subject has one active Fish voice.
  // A failed check reads as no voice, so the room stays text-only.
  const voiceAvailable = await withActor(actor, async (tx) =>
    (await memorialVoicePermitted(tx, actor.accountId, gate.subjectId)) && (await activeFishVoice(tx, gate.subjectId)) != null,
  ).catch(() => false);
  const subject = await withActor(actor, (tx) =>
    tx.selectFrom("subjects").select("active_snapshot_id").where("id", "=", gate.subjectId).executeTakeFirst(),
  );
  const existing = subject?.active_snapshot_id ? await reusableSession(actor, gate.subjectId, subject.active_snapshot_id) : null;
  if (existing) {
    // A failed restore leaves the room empty, as before. The session itself is unaffected.
    const turns = await restoreTalkTurns(actor, existing).catch(() => []);
    const starters = turns.length > 0 ? [] : await talkStarters(actor, gate.subjectId, subject?.active_snapshot_id ?? null, validated.locale);
    return TalkOpenResponseSchema.parse({ sessionId: existing, locale: validated.locale, displayName: gate.displayName, voiceAvailable, turns, starters });
  }
  try {
    const opened = await startConversation(
      { run: actorRun(actor) },
      // The talk room tells the listener that unanswered and flagged questions may reach the keeper.
      { accountId: actor.accountId, subjectId: gate.subjectId, mode: "MEMORIAL_TEXT", keeperNotice: true },
    );
    return TalkOpenResponseSchema.parse({
      sessionId: opened.sessionId,
      locale: validated.locale,
      displayName: gate.displayName,
      voiceAvailable,
      turns: [],
      starters: await talkStarters(actor, gate.subjectId, subject?.active_snapshot_id ?? null, validated.locale),
    });
  } catch (err) {
    if (err instanceof ConversationUnavailable) throw new ServiceError("forbidden", "talk_unavailable");
    throw err;
  }
}

/**
 * Opening chips for an empty room: the newest titled stories in the live snapshot that this listener may see, read
 * under withActor so RLS keeps hidden stories out. Each chip names one visible unit of that story. A failed read
 * returns no chips; the room still opens.
 */
async function talkStarters(
  actor: ServiceActor,
  subjectId: string,
  snapshotId: string | null,
  locale: "en" | "vi",
): Promise<TalkSuggestionView[]> {
  if (!snapshotId) return [];
  try {
    const rows = await withActor(actor, async (tx) =>
      (
        await sql<{ unit_id: string; metadata_json: unknown }>`
          select unit_id, metadata_json from (
            select distinct on (a.id) u.id as unit_id, v.metadata_json, a.created_at
            from retrieval_units u
            join segments s on s.id = u.source_segment_ids[1] and s.workspace_id = u.workspace_id
              and s.subject_id = u.subject_id and s.review_state = 'APPROVED'
            join assets a on a.id = s.asset_id and a.workspace_id = u.workspace_id and a.subject_id = u.subject_id
              and a.state = 'APPROVED'
            left join lateral (
              select metadata_json from asset_versions
              where asset_id = a.id and workspace_id = a.workspace_id
              order by version desc
              limit 1
            ) v on true
            where u.snapshot_id = ${snapshotId}::uuid
              and u.subject_id = ${subjectId}::uuid
              and u.state = 'ACTIVE'
            order by a.id, u.created_at
          ) per_story
          order by created_at desc
          limit 12
        `.execute(tx)
      ).rows,
    );
    return suggestFromTitles(rows.map((row) => ({ unitId: row.unit_id, title: readTitle(row.metadata_json) })), locale, 3);
  } catch {
    return [];
  }
}

/**
 * The committed turns of an open session, oldest first, capped at TALK_RESTORE_LIMIT (the newest are kept).
 * Read as the session's own viewer under withActor (RLS). Returns no turns unless the session is still ACTIVE and
 * unexpired, on the subject's live snapshot, under the subject's current policy epoch, and the listener's gate is open.
 * Each view is built the way runTalkTurn builds it, so a restored room matches the room the answer streamed.
 */
type RestorableTalkSession = {
  id: string;
  subject_id: string;
  snapshot_id: string;
  workspace_id: string;
  policy_epoch: number;
};

async function restorableTalkSession(actor: ServiceActor, sessionId: string): Promise<RestorableTalkSession | null> {
  const id = UuidSchema.parse(sessionId);
  const session = await withActor(actor, (tx) =>
    tx
      .selectFrom("sessions")
      .select(["id", "subject_id", "snapshot_id", "workspace_id", "state", "expires_at", "policy_epoch"])
      .where("id", "=", id)
      .where("viewer_id", "=", actor.accountId)
      .executeTakeFirst(),
  );
  if (!session?.snapshot_id || session.state !== "ACTIVE" || new Date(session.expires_at).getTime() <= Date.now()) return null;
  const subject = await withActor(actor, (tx) =>
    tx.selectFrom("subjects").select(["active_snapshot_id", "policy_epoch"]).where("id", "=", session.subject_id).executeTakeFirst(),
  );
  if (!subject || subject.active_snapshot_id !== session.snapshot_id) return null;
  if (Number(subject.policy_epoch) !== Number(session.policy_epoch)) return null;
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state !== "open") return null;
  return {
    id: session.id,
    subject_id: session.subject_id,
    snapshot_id: session.snapshot_id,
    workspace_id: session.workspace_id,
    policy_epoch: session.policy_epoch,
  };
}

/** Committed turns plus whether this session can still be restored. */
export async function restoreTalkSession(
  actor: ServiceActor,
  sessionId: string,
): Promise<{ turns: TalkRestoredTurn[]; restorable: boolean }> {
  const session = await restorableTalkSession(actor, sessionId);
  if (!session) return { turns: [], restorable: false };
  return { turns: await restoreTalkTurns(actor, sessionId), restorable: true };
}

export async function restoreTalkTurns(actor: ServiceActor, sessionId: string): Promise<TalkRestoredTurn[]> {
  const session = await restorableTalkSession(actor, sessionId);
  if (!session) return [];

  const rows = await withActor(actor, (tx) =>
    tx
      .selectFrom("turns")
      .select(["id", "request_id", "input_text", "output_envelope", "speech", "seq"])
      .where("session_id", "=", session.id)
      .where("state", "=", "COMMITTED")
      .where("policy_epoch", "=", session.policy_epoch)
      .orderBy("seq", "desc")
      .limit(TALK_RESTORE_LIMIT)
      .execute(),
  );
  const committed = rows
    .flatMap((row) => {
      const stored = readCommitted(row.output_envelope);
      return stored && row.input_text ? [{ row, stored }] : [];
    })
    .reverse();
  if (committed.length === 0) return [];

  const sessionRow: SessionRow = {
    id: session.id,
    subject_id: session.subject_id,
    snapshot_id: session.snapshot_id,
    workspace_id: session.workspace_id,
  };
  return withActor(actor, async (tx) => {
    const feedback = await tx
      .selectFrom("turn_feedback")
      .select(["turn_id", "rating"])
      .where("session_id", "=", session.id)
      .execute();
    const ratingByTurn = new Map(
      feedback.flatMap((item) =>
        item.rating === "HELPFUL" || item.rating === "NOT_RIGHT" ? [[item.turn_id, item.rating] as const] : [],
      ),
    );
    const out: TalkRestoredTurn[] = [];
    for (const { row, stored } of committed) {
      const plan = parseStoredSpeech(row.speech);
      const locale = plan?.locale ?? "en";
      const refs = stored.envelope.utterances.flatMap((item) => item.evidence);
      const evidence = await evidenceIn(tx, sessionRow, uniqueRefs(refs), locale);
      const visible = await visibleIn(
        tx,
        sessionRow,
        stored.suggestions.map((item) => item.unitId),
      );
      const safety = classify(row.input_text ?? "").route.kind === "CRISIS" ? "CRISIS" : "NONE";
      const originalClip = await resolveOriginalClipIn(tx, sessionRow, stored.envelope, locale).catch(() => undefined);
      let view: TalkAnswerView;
      try {
        view = toTalkView({
          envelope: stored.envelope,
          speech: plan?.lines ?? [],
          evidence,
          suggestions: stored.suggestions,
          visibleUnitIds: [...visible],
          locale,
          safety,
          ...(originalClip ? { originalClip } : {}),
        });
      } catch {
        continue;
      }
      const rating = ratingByTurn.get(row.id);
      const parsed = TalkRestoredTurnSchema.safeParse({
        requestId: row.request_id,
        asked: row.input_text,
        view,
        ...(rating ? { rating } : {}),
      });
      if (parsed.success) out.push(parsed.data);
    }
    return out;
  });
}

async function stopInFlight(actor: ServiceActor, sessionId: string, turnId: string | null): Promise<"cancelled" | "cancelling" | "not_processing"> {
  const run = actorRun(actor);
  let status: "cancelled" | "cancelling" | "not_processing" = "not_processing";
  if (turnId) {
    try {
      status = await cancelTurn(run, leaseStore(), turnId);
    } catch {
      status = "cancelling";
    }
  }
  try {
    await interruptSession(run, sessionId);
  } catch {
    /* the session is already gone */
  }
  return status;
}

/**
 * Stop a turn. With a request id only that turn is cancelled (CX-04): a late cancel for a superseded question must
 * not land on the question that replaced it, and must not flag the new turn through a session-wide interrupt.
 * Without one (older clients), the newest in-progress turn is cancelled and the session interrupted, as before.
 */
export async function cancelTalkTurn(actor: ServiceActor, sessionId: string, input?: unknown): Promise<{ status: "cancelled" | "cancelling" | "not_processing" }> {
  const session = await loadSession(actor, sessionId);
  const parsed = input === undefined ? undefined : CancelTalkTurnSchema.safeParse(input);
  if (parsed && !parsed.success) throw new ServiceError("invalid", "invalid_cancel");
  const requestId = parsed?.data.requestId;
  if (requestId) {
    const target = await withActor(actor, (tx) =>
      tx
        .selectFrom("turns")
        .select("id")
        .where("session_id", "=", session.id)
        .where("request_id", "=", requestId)
        .where("state", "=", "PROCESSING")
        .executeTakeFirst(),
    );
    if (!target) return { status: "not_processing" };
    try {
      return { status: await cancelTurn(actorRun(actor), leaseStore(), target.id) };
    } catch {
      return { status: "cancelling" };
    }
  }
  const turn = await withActor(actor, (tx) =>
    tx
      .selectFrom("turns")
      .select("id")
      .where("session_id", "=", session.id)
      .where("state", "=", "PROCESSING")
      .orderBy("seq", "desc")
      .executeTakeFirst(),
  );
  const status = await stopInFlight(actor, session.id, turn?.id ?? null);
  return { status };
}

const CancelTalkTurnSchema = z.strictObject({ requestId: UuidSchema.optional() });

export async function closeTalk(actor: ServiceActor, sessionId: string): Promise<{ closed: true }> {
  const session = await loadSession(actor, sessionId);
  await stopInFlight(actor, session.id, null);
  await withActor(actor, (tx) =>
    tx
      .updateTable("sessions")
      .set({ state: "CLOSED", closed_at: new Date(), close_reason: "goodbye" })
      .where("id", "=", session.id)
      .execute(),
  );
  return { closed: true };
}

/** Fixed one-minute window. Throws rate_limited once the viewer already has `limit` turns in it. */
export async function enforceTurnRate(
  store: TurnWindowStore,
  key: { viewerId: string; subjectId: string },
  limit: number,
  nowMs: number,
): Promise<void> {
  const count = await store.countSince(key, nowMs - 60_000);
  if (count >= limit) throw new ServiceError("conflict", "rate_limited");
}

type HeardCheck = {
  requestId: string;
  turnRequestId: string;
  lastFullLineIndex: number | null;
  cutLineIndex: number | null;
};

/**
 * Turn preflight context loaded in one withActor transaction so admitTalkTurn and runTalkTurn
 * share a single atomic read of session, talk gate, viewer address rules, subject locale and
 * optional barge-in verification.
 */
export type TalkTurnPreflight = {
  actorId: string;
  session: SessionRow;
  gate: TalkGate | null;
  viewer: { relation: string | null; scope: string | null };
  subjectLocale: "en" | "vi" | null;
  policyEpoch: number | null;
  personaVersionId: string | null;
  lastCommittedTurnId: string | null;
  heardChecked: HeardCheck | null;
  heard: HeardSpan | undefined;
  recentTurnCount?: number;
};

export type TurnPreflightOpts = {
  requestId?: string;
  heard?: HeardSpan;
  rateWindowSinceMs?: number;
};

/**
 * Load session, talk gate, viewer context, subject locale, optional barge-in check and optional
 * rate-window count inside one withActor transaction (RLS enforced).
 */
export async function loadTurnPreflight(
  actor: ServiceActor,
  sessionId: string,
  opts?: TurnPreflightOpts,
): Promise<TalkTurnPreflight> {
  const id = UuidSchema.parse(sessionId);
  const checkHeard = opts?.heard != null && opts?.requestId != null;

  return withActor(actor, async (tx) => {
    const sessionRow = await tx
      .selectFrom("sessions")
      .select(["id", "subject_id", "snapshot_id", "workspace_id", "policy_epoch"])
      .where("id", "=", id)
      .executeTakeFirst();
    if (!sessionRow?.snapshot_id) throw new ServiceError("not_found", "session_not_found");
    const session: SessionRow = {
      id: sessionRow.id,
      subject_id: sessionRow.subject_id,
      snapshot_id: sessionRow.snapshot_id,
      workspace_id: sessionRow.workspace_id,
    };

    const [subject, memberships, grants, links, sessionSnapshot, rateRow, latestTurn, latestCommittedTurn] = await Promise.all([
      tx
        .selectFrom("subjects")
        .select(["id", "workspace_id", "display_name", "active_snapshot_id", "lifecycle_state", "locale", "policy_epoch"])
        .where("id", "=", session.subject_id)
        .executeTakeFirst(),
      tx
        .selectFrom("memberships")
        .select("role")
        .where("account_id", "=", actor.accountId)
        .where("workspace_id", "=", session.workspace_id)
        .where((eb) => eb.or([eb("subject_id", "is", null), eb("subject_id", "=", session.subject_id)]))
        .where("status", "=", "ACTIVE")
        .where("revoked_at", "is", null)
        .execute(),
      tx
        .selectFrom("grants")
        .select(["action", "revoked_at", "valid_from", "expires_at", "audience_id"])
        .where("grantee_account_id", "=", actor.accountId)
        .where("subject_id", "=", session.subject_id)
        .execute(),
      tx
        .selectFrom("relationships")
        .innerJoin("person_entities as listener", "listener.id", "relationships.from_person_id")
        .innerJoin("person_entities as subject_self", "subject_self.id", "relationships.to_person_id")
        .select("relationships.relationship_type as relation")
        .where("relationships.subject_id", "=", session.subject_id)
        .where("relationships.evidence_status", "=", "APPROVED")
        .where("listener.verified_account_id", "=", actor.accountId)
        .where("subject_self.is_subject_self", "=", true)
        .execute(),
      tx.selectFrom("snapshots").select(["status", "persona_version_id"]).where("id", "=", session.snapshot_id).executeTakeFirst(),
      opts?.rateWindowSinceMs != null
        ? tx
            .selectFrom("turns")
            .innerJoin("sessions", "sessions.id", "turns.session_id")
            .select((eb) => eb.fn.countAll<number>().as("n"))
            .where("sessions.viewer_id", "=", actor.accountId)
            .where("sessions.subject_id", "=", session.subject_id)
            .where("turns.created_at", ">=", new Date(opts.rateWindowSinceMs))
            .executeTakeFirst()
        : Promise.resolve(undefined),
      checkHeard
        ? tx
            .selectFrom("turns")
            .select(["request_id", "state"])
            .where("session_id", "=", session.id)
            .where("request_id", "!=", opts!.requestId!)
            .orderBy("seq", "desc")
            .limit(1)
            .executeTakeFirst()
        : Promise.resolve(undefined),
      tx
        .selectFrom("turns")
        .select("id")
        .where("session_id", "=", session.id)
        .where("state", "=", "COMMITTED")
        .where("policy_epoch", "=", sessionRow.policy_epoch)
        .orderBy("seq", "desc")
        .limit(1)
        .executeTakeFirst()
        .catch(() => undefined),
    ]);

    let gate: TalkGate | null = null;
    if (subject) {
      // sessions(workspace_id, subject_id) references subjects(workspace_id, id), so these match in
      // Postgres; fall back defensively if a test double supplies a different workspace_id.
      const roles =
        subject.workspace_id === session.workspace_id
          ? memberships
          : await tx
              .selectFrom("memberships")
              .select("role")
              .where("account_id", "=", actor.accountId)
              .where("workspace_id", "=", subject.workspace_id)
              .where((eb) => eb.or([eb("subject_id", "is", null), eb("subject_id", "=", session.subject_id)]))
              .where("status", "=", "ACTIVE")
              .where("revoked_at", "is", null)
              .execute();
      const published = !subject.active_snapshot_id
        ? false
        : subject.active_snapshot_id === session.snapshot_id
          ? sessionSnapshot?.status === "PUBLISHED"
          : await readPublished(tx, subject.active_snapshot_id);
      const state = talkAccess({
        roles: roles.map((row) => row.role),
        grants: grants.map((row) => ({
          action: row.action,
          revokedAt: row.revoked_at,
          validFrom: row.valid_from,
          expiresAt: row.expires_at,
        })),
        now: new Date(),
        published,
        lifecycleState: subject.lifecycle_state,
      });
      gate = TalkGateSchema.parse({ state, subjectId: session.subject_id, displayName: subject.display_name });
    }

    const relations = new Set(links.map((row) => row.relation.trim()).filter(Boolean));
    const liveMemorialGrants = grants.filter(
      (row) => row.revoked_at == null && (row.action === "MEMORIAL_TEXT" || row.action === "MEMORIAL_VOICE"),
    );
    const firstAudience = liveMemorialGrants[0]?.audience_id ?? null;
    const scoped = firstAudience != null && liveMemorialGrants.every((row) => row.audience_id === firstAudience);
    const viewer = {
      relation: relations.size === 1 ? [...relations][0]! : null,
      scope: scoped ? firstAudience : null,
    };

    const subjectLocale = subject?.locale?.startsWith("vi") ? "vi" : subject?.locale?.startsWith("en") ? "en" : null;
    const sessionEpoch = sessionRow.policy_epoch != null ? Number(sessionRow.policy_epoch) : null;
    const subjectEpoch = subject?.policy_epoch != null ? Number(subject.policy_epoch) : null;
    const policyEpoch =
      sessionEpoch != null &&
      subjectEpoch != null &&
      Number.isFinite(sessionEpoch) &&
      sessionEpoch === subjectEpoch &&
      subject?.active_snapshot_id === session.snapshot_id &&
      sessionSnapshot?.status === "PUBLISHED"
        ? subjectEpoch
        : null;
    const personaVersionId = sessionSnapshot?.persona_version_id ?? null;
    const lastCommittedTurnId = typeof latestCommittedTurn?.id === "string" ? latestCommittedTurn.id : null;

    // A barge-in report only applies when it names this session's newest other turn and that turn is committed.
    const heard: HeardSpan | undefined =
      checkHeard && latestTurn && latestTurn.request_id === opts!.heard!.turnRequestId && latestTurn.state === "COMMITTED"
        ? {
            turnRequestId: opts!.heard!.turnRequestId,
            lastFullLineIndex: opts!.heard!.lastFullLineIndex,
            cutLineIndex: opts!.heard!.cutLineIndex,
          }
        : undefined;

    const heardChecked: HeardCheck | null = checkHeard
      ? {
          requestId: opts!.requestId!,
          turnRequestId: opts!.heard!.turnRequestId,
          lastFullLineIndex: opts!.heard!.lastFullLineIndex,
          cutLineIndex: opts!.heard!.cutLineIndex,
        }
      : null;

    return {
      actorId: actor.accountId,
      session,
      gate,
      viewer,
      subjectLocale,
      policyEpoch,
      personaVersionId,
      lastCommittedTurnId,
      heardChecked,
      heard,
      ...(opts?.rateWindowSinceMs != null ? { recentTurnCount: Number(rateRow?.n ?? 0) } : {}),
    };
  });
}

/**
 * Admit one text turn before the pipeline runs and return the preflight context so runTalkTurn
 * avoids redundant pre-turn transactions. Limit from config/limits.yaml
 * (text_turns_per_viewer_per_minute). Throws ServiceError("conflict", "rate_limited"); the route
 * maps it to 429.
 */
export async function admitTalkTurn(
  actor: ServiceActor,
  sessionId: string,
  opts?: { requestId?: string; heard?: HeardSpan },
): Promise<TalkTurnPreflight> {
  rejectMock();
  const limit = loadLimits().limits.text_turns_per_viewer_per_minute;
  const nowMs = Date.now();
  if (runtime.turnWindow) {
    const preflight = await loadTurnPreflight(actor, sessionId, {
      requestId: opts?.requestId,
      heard: opts?.heard,
    });
    await enforceTurnRate(runtime.turnWindow, { viewerId: actor.accountId, subjectId: preflight.session.subject_id }, limit, nowMs);
    return preflight;
  }
  const preflight = await loadTurnPreflight(actor, sessionId, {
    requestId: opts?.requestId,
    heard: opts?.heard,
    rateWindowSinceMs: nowMs - 60_000,
  });
  if ((preflight.recentTurnCount ?? 0) >= limit) throw new ServiceError("conflict", "rate_limited");
  return preflight;
}

/**
 * The listener's relation and audience, for the answer's address rules.
 * Relation: an approved relationship from the listener's person entity to the subject's own entity.
 * Scope: the one audience every live memorial grant of this listener points at. Anything else is null.
 */
export async function viewerContext(actor: ServiceActor, subjectId: string): Promise<{ relation: string | null; scope: string | null }> {
  return withActor(actor, async (tx) => {
    const links = await tx
      .selectFrom("relationships")
      .innerJoin("person_entities as listener", "listener.id", "relationships.from_person_id")
      .innerJoin("person_entities as subject_self", "subject_self.id", "relationships.to_person_id")
      .select("relationships.relationship_type as relation")
      .where("relationships.subject_id", "=", subjectId)
      .where("relationships.evidence_status", "=", "APPROVED")
      .where("listener.verified_account_id", "=", actor.accountId)
      .where("subject_self.is_subject_self", "=", true)
      .execute();
    const relations = new Set(links.map((row) => row.relation.trim()).filter(Boolean));
    const grants = await tx
      .selectFrom("grants")
      .select("audience_id")
      .where("grantee_account_id", "=", actor.accountId)
      .where("subject_id", "=", subjectId)
      .where("action", "in", ["MEMORIAL_TEXT", "MEMORIAL_VOICE"])
      .where("revoked_at", "is", null)
      .execute();
    const first = grants[0]?.audience_id ?? null;
    const scoped = first != null && grants.every((row) => row.audience_id === first);
    return { relation: relations.size === 1 ? [...relations][0]! : null, scope: scoped ? first : null };
  });
}

function readTitle(value: unknown): string | null {
  try {
    const row = typeof value === "string" ? JSON.parse(value) : value;
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const title = (row as { title?: unknown }).title;
    return typeof title === "string" ? title : null;
  } catch {
    return null;
  }
}

type CitationRef = { segmentId: string; charStart?: number; charEnd?: number };

/**
 * Resolve one cited span. The unit is chosen by the span, not by an arbitrary first row:
 * only units whose text holds the span, and that agree on it, become evidence.
 */
async function resolveEvidence(tx: Tx, session: SessionRow, ref: CitationRef, locale: "en" | "vi"): Promise<TalkEvidence | null> {
  const units = await sql<{ id: string; text: string; time_from: Date | null; source_segment_ids: string[] }>`
    select id::text as id, text, time_from, source_segment_ids::text[] as source_segment_ids
    from retrieval_units
    where subject_id = ${session.subject_id}
      and snapshot_id = ${session.snapshot_id}
      and state = 'ACTIVE'
      and unit_kind <> 'CLAIM'
      and ${ref.segmentId} = any(source_segment_ids)
    order by id
  `.execute(tx);
  if (units.rows.length === 0) return null;
  // The verifier's offsets are in the cited segment's own text. Windows join segments, so shift into unit coordinates.
  const segmentIds = [...new Set(units.rows.flatMap((row) => row.source_segment_ids))];
  const segmentRows = await tx.selectFrom("segments").select(["id", "native_text"]).where("id", "in", segmentIds).execute();
  const segmentTexts = new Map(segmentRows.map((row) => [row.id, row.native_text ?? ""]));
  const candidates = units.rows.flatMap((row) => {
    const shifted = segmentSpanInUnit(
      { text: row.text, sourceSegmentIds: row.source_segment_ids },
      segmentTexts,
      { segmentId: ref.segmentId, charStart: ref.charStart, charEnd: ref.charEnd },
    );
    return shifted ? [{ unitId: row.id, text: row.text, ...shifted }] : [];
  });
  if (candidates.length === 0) return null;
  const first = candidates[0]!;
  const cited = resolveCitation(
    candidates.filter((item) => item.charStart === first.charStart).map((item) => ({ unitId: item.unitId, text: item.text })),
    { charStart: first.charStart, charEnd: first.charEnd },
  );
  if (!cited) return null;
  const unit = units.rows.find((row) => row.id === cited.unitId);
  const meta = await sql<{ source_date_text: string | null; metadata_json: unknown }>`
    select a.source_date_text, v.metadata_json
    from segments s
    join assets a on a.id = s.asset_id
    left join lateral (
      select metadata_json from asset_versions
      where asset_id = s.asset_id
      order by version desc
      limit 1
    ) v on true
    where s.id = ${ref.segmentId}
  `.execute(tx);
  const info = meta.rows[0];
  const date = storyDate(info?.source_date_text, unit?.time_from);
  return {
    refKey: storyCitationKey(ref),
    segmentId: ref.segmentId,
    unitId: cited.unitId,
    label: storyLabel(readTitle(info?.metadata_json), locale),
    excerpt: cited.excerpt,
    charStart: cited.charStart,
    charEnd: cited.charEnd,
    ...(date ? { date } : {}),
  };
}

/** Citations with a valid segment id, one per segment and span. */
function uniqueRefs(refs: CitationRef[]): CitationRef[] {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    if (!UuidSchema.safeParse(ref.segmentId).success) return false;
    const key = storyCitationKey(ref);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function evidenceIn(tx: Tx, session: SessionRow, unique: CitationRef[], locale: "en" | "vi"): Promise<TalkEvidence[]> {
  const out: TalkEvidence[] = [];
  for (const ref of unique) {
    const item = await resolveEvidence(tx, session, ref, locale);
    if (item) out.push(item);
  }
  return out;
}

async function loadEvidence(actor: ServiceActor, session: SessionRow, refs: CitationRef[], locale: "en" | "vi"): Promise<TalkEvidence[]> {
  const unique = uniqueRefs(refs);
  if (unique.length === 0) return [];
  return withActor(actor, (tx) => evidenceIn(tx, session, unique, locale));
}

function isPlayableOriginalAudio(kind: string | null | undefined, mime: string | null | undefined): boolean {
  if (kind === "AUDIO") return true;
  if (typeof mime === "string" && mime.toLowerCase().startsWith("audio/")) return true;
  return false;
}

/**
 * Resolves safe viewer-facing `originalClip` metadata for an `ORIGINAL_PLAYBACK` envelope under `withActor` RLS.
 * Returns undefined when the underlying asset is not an approved audio recording visible to this viewer.
 * Never exposes S3 keys or presigned URLs.
 */
async function resolveOriginalClipIn(
  tx: Tx,
  session: SessionRow,
  envelope: AnswerEnvelope,
  locale: "en" | "vi",
): Promise<TalkOriginalClip | undefined> {
  if (envelope.outcome !== "ORIGINAL_PLAYBACK" || !envelope.originalClip) return undefined;
  const clip = envelope.originalClip;
  if (!UuidSchema.safeParse(clip.assetId).success || !UuidSchema.safeParse(clip.segmentId).success) return undefined;
  if (typeof (tx as { executeQuery?: unknown }).executeQuery !== "function") return undefined;
  const meta = await sql<{
    kind: string;
    state: string;
    mime: string | null;
    sniffed_mime: string | null;
    blob_state: string | null;
    metadata_json: unknown;
  }>`
    select a.kind, a.state, b.mime, b.sniffed_mime, b.state as blob_state, v.metadata_json
    from segments s
    join assets a on a.id = s.asset_id
    join blobs b on b.id = a.original_blob_id and b.workspace_id = a.workspace_id
    left join lateral (
      select metadata_json from asset_versions
      where asset_id = a.id
      order by version desc
      limit 1
    ) v on true
    where s.id = ${clip.segmentId}::uuid
      and s.asset_id = ${clip.assetId}::uuid
      and a.subject_id = ${session.subject_id}::uuid
      and a.state = 'APPROVED'
      and b.state <> 'PURGED'
    limit 1
  `.execute(tx);
  const row = meta.rows[0];
  if (!row || !isPlayableOriginalAudio(row.kind, row.sniffed_mime ?? row.mime)) return undefined;
  const restricted = await restrictedAudioRanges(tx, session.workspace_id, session.subject_id, clip.assetId);
  if (audioBlocked(restricted, clip.startMs, clip.endMs)) return undefined;
  return buildOriginalClipView({
    sessionId: session.id,
    turnId: envelope.turnId,
    assetId: clip.assetId,
    segmentId: clip.segmentId,
    startMs: clip.startMs,
    endMs: clip.endMs,
    title: readTitle(row.metadata_json),
    locale,
  });
}

async function loadOriginalClip(
  actor: ServiceActor,
  session: SessionRow,
  envelope: AnswerEnvelope,
  locale: "en" | "vi",
): Promise<TalkOriginalClip | undefined> {
  if (envelope.outcome !== "ORIGINAL_PLAYBACK" || !envelope.originalClip) return undefined;
  return withActor(actor, (tx) => resolveOriginalClipIn(tx, session, envelope, locale)).catch(() => undefined);
}

async function visibleIn(tx: Tx, session: SessionRow, unitIds: string[]): Promise<Set<string>> {
  const ids = unitIds.filter((id) => UuidSchema.safeParse(id).success);
  if (ids.length === 0) return new Set();
  const rows = await tx
    .selectFrom("retrieval_units")
    .select("id")
    .where("snapshot_id", "=", session.snapshot_id)
    .where("subject_id", "=", session.subject_id)
    .where("state", "=", "ACTIVE")
    .where("id", "in", ids)
    .execute();
  return new Set(rows.map((row) => row.id));
}

async function visibleUnits(actor: ServiceActor, session: SessionRow, unitIds: string[]): Promise<Set<string>> {
  if (unitIds.every((id) => !UuidSchema.safeParse(id).success)) return new Set();
  return withActor(actor, (tx) => visibleIn(tx, session, unitIds));
}

/** One verified, citation-resolved line as presented to the listener. */
export type TalkViewLine = TalkLine;

/**
 * Events emitted by `runTalkTurn` once a committed turn's lines are verified, citation-resolved,
 * and speech-persisted. Callbacks must never alter the committed turn result.
 */
export type TalkTurnEvent = {
  type: "line";
  turnId: string;
  index: number;
  line: TalkViewLine;
};

export type TalkTurnListener = (event: TalkTurnEvent) => void;

export type TalkLinePayload = {
  turnId: string;
  index: number;
  line: TalkViewLine;
};

const GROUNDED_LINE_KINDS = new Set<TalkLine["kind"]>(["DIRECT", "CORROBORATED"]);

/**
 * Strict Invariant 4 and ADR 0007 guard for early SSE line emission.
 * Autobiographical claims (`DIRECT` / `CORROBORATED`) must carry resolved, viewer-visible citations,
 * and `turns.speech` must already be persisted so `GET /audio` succeeds immediately on receipt.
 */
function isLineStreamable(line: TalkViewLine, speechPersisted: boolean): boolean {
  if (!speechPersisted) return false;
  if (GROUNDED_LINE_KINDS.has(line.kind) && line.sources.length === 0) return false;
  return true;
}

type SpeechPlanResult = {
  plan: StoredSpeech;
  /** True when `turns.speech` is persisted in Postgres for this turn. */
  persisted: boolean;
};

/**
 * The speech plan of a turn. A fresh turn stores its plan with the commit. A replay has no lines, so it reads the stored plan.
 * If the plan cannot be stored, the turn is shown text-only: a voice never plays without a stored plan.
 */
async function speechPlanFor(
  actor: ServiceActor,
  sessionId: string,
  result: { envelope: { turnId: string }; lines?: OutputLine[] },
  locale: "en" | "vi",
): Promise<SpeechPlanResult> {
  const fresh = (result.lines ?? [])
    .filter((line) => !line.bridge)
    .map((line): TalkSpeechLine => ({ text: line.text, voice: line.voice, speakText: line.speakText, caption: line.caption }));
  if (fresh.length > 0) {
    const plan: StoredSpeech = { locale, lines: fresh };
    try {
      await storeSpeech(actor, sessionId, result.envelope.turnId, plan);
      return { plan, persisted: true };
    } catch {
      return { plan: { locale, lines: fresh.map((line) => ({ ...line, voice: "TEXT_ONLY", speakText: null })) }, persisted: false };
    }
  }
  const stored = await readStoredSpeech(actor, sessionId, result.envelope.turnId);
  return stored ? { plan: stored, persisted: true } : { plan: { locale, lines: [] }, persisted: false };
}

/**
 * The one post-commit write to a turn's answer (ADR 0016 §12). A committed turn stores { envelope, suggestions }; this
 * replaces only the nested envelope (suggestions stay as committed) and the speech plan, and only while the stored
 * envelope still has exactly the utterances it was committed with, so a replay or a second writer never appends twice.
 */
export function narratorAmendSql(input: {
  turnId: string;
  sessionId: string;
  utteranceCount: number;
  envelope: AnswerEnvelope;
  speech: StoredSpeech;
}) {
  return sql`update turns
    set output_envelope = jsonb_set(output_envelope, '{envelope}', ${JSON.stringify(input.envelope)}::jsonb),
        speech = ${JSON.stringify(input.speech)}::jsonb
    where id = ${input.turnId}
      and session_id = ${input.sessionId}
      and state = 'COMMITTED'
      and jsonb_array_length(output_envelope->'envelope'->'utterances') = ${input.utteranceCount}`;
}

/** How long a talk turn keeps its stream open for the narrator sentence after her lines are out. */
const NARRATOR_WAIT_MS = 9_000;

/**
 * Stores the narrator amendment of a committed answer (ADR 0016 §12) and returns the amended view, or null.
 * The update is a single append: it applies only while the stored answer still has exactly its original utterances, so
 * a replay or a second writer never adds the narrator twice. Every narrator line must resolve to visible sources.
 */
async function amendWithNarrator(input: {
  actor: ServiceActor;
  sessionId: string;
  narrator: Promise<NarratorOutcome>;
  original: AnswerEnvelope;
  plan: StoredSpeech;
  signal: AbortSignal | undefined;
  build: (envelope: AnswerEnvelope, speech: TalkSpeechLine[]) => ReturnType<typeof TalkAnswerViewSchema.safeParse>;
}): Promise<TalkAnswerView | null> {
  // One metadata line per answered turn: the turn id and an outcome code. Never text (invariant 7).
  const report = (code: string) => console.info("talk.narrator", JSON.stringify({ turnId: input.original.turnId, outcome: code }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const outcome = await Promise.race([
    input.narrator.catch((): NarratorOutcome => ({ amendment: null, code: "error" })),
    new Promise<NarratorOutcome>((resolve) => {
      timer = setTimeout(() => resolve({ amendment: null, code: "timeout" }), NARRATOR_WAIT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
  const amendment = outcome.amendment;
  if (!amendment || input.signal?.aborted) {
    report(input.signal?.aborted ? "cancelled" : outcome.code);
    return null;
  }
  const added = amendment.lines.map((line): TalkSpeechLine => ({ text: line.text, voice: line.voice, speakText: line.speakText, caption: line.caption }));
  const speech: StoredSpeech = { locale: input.plan.locale, lines: [...input.plan.lines, ...added] };
  const view = input.build(amendment.envelope, speech.lines);
  if (!view.success) {
    report("view_invalid");
    return null;
  }
  // Each narrator line must show its sources to this viewer, as her own lines must (invariant 4).
  const fresh = view.data.lines.slice(input.original.utterances.length);
  if (fresh.length === 0 || fresh.some((line) => line.sources.length === 0)) {
    report("no_sources");
    return null;
  }
  try {
    const updated = await withActor(input.actor, (tx) =>
      narratorAmendSql({
        turnId: input.original.turnId,
        sessionId: input.sessionId,
        utteranceCount: input.original.utterances.length,
        envelope: amendment.envelope,
        speech,
      }).execute(tx),
    );
    const stored = Number(updated.numAffectedRows ?? 0) === 1;
    report(stored ? "stored" : "not_updated");
    return stored ? view.data : null;
  } catch (error) {
    report(`store_failed:${error instanceof Error ? error.name : "unknown"}`);
    return null;
  }
}

async function storeSpeech(actor: ServiceActor, sessionId: string, turnId: string, plan: StoredSpeech): Promise<void> {
  const updated = await withActor(actor, (tx) =>
    tx
      .updateTable("turns")
      .set({ speech: JSON.parse(JSON.stringify(plan)) })
      .where("id", "=", turnId)
      .where("session_id", "=", sessionId)
      .where("state", "=", "COMMITTED")
      .executeTakeFirst(),
  );
  if (Number(updated.numUpdatedRows) !== 1) throw new Error("speech_plan_not_stored");
}

async function readStoredSpeech(actor: ServiceActor, sessionId: string, turnId: string): Promise<StoredSpeech | null> {
  const row = await withActor(actor, (tx) =>
    tx.selectFrom("turns").select("speech").where("id", "=", turnId).where("session_id", "=", sessionId).executeTakeFirst(),
  );
  return parseStoredSpeech(row?.speech);
}

function canReusePreflight(
  preflight: TalkTurnPreflight | undefined,
  actorId: string,
  sessionId: string,
  validated: { requestId: string; heard?: HeardSpan },
): preflight is TalkTurnPreflight {
  if (!preflight || preflight.actorId !== actorId || preflight.session.id !== sessionId) return false;
  if (!validated.heard) return true;
  const checked = preflight.heardChecked;
  return (
    checked != null &&
    checked.requestId === validated.requestId &&
    checked.turnRequestId === validated.heard.turnRequestId &&
    checked.lastFullLineIndex === validated.heard.lastFullLineIndex &&
    checked.cutLineIndex === validated.heard.cutLineIndex
  );
}

export async function runTalkTurn(
  actor: ServiceActor,
  sessionId: string,
  input: unknown,
  opts?: {
    signal?: AbortSignal;
    preflight?: TalkTurnPreflight;
    onEvent?: TalkTurnListener;
    onLine?: (event: TalkLinePayload) => void;
  },
): Promise<TalkAnswerView> {
  const validated = TalkTurnRequestSchema.parse(input);
  const id = UuidSchema.parse(sessionId);
  const preflight = canReusePreflight(opts?.preflight, actor.accountId, id, validated)
    ? opts.preflight
    : await loadTurnPreflight(actor, id, {
        requestId: validated.requestId,
        heard: validated.heard,
      });
    const { session, gate, viewer, subjectLocale, policyEpoch, personaVersionId, lastCommittedTurnId, heard } = preflight;
  if (!gate) throw new ServiceError("not_found", "subject_not_found");
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");
  let turnId: string | null = null;
  let settled = false;
  const onAbort = () => {
    if (!settled) void stopInFlight(actor, session.id, turnId);
  };
  opts?.signal?.addEventListener("abort", onAbort);
  try {
    if (opts?.signal?.aborted) throw new ServiceError("conflict", "turn_cancelled");
    // Opportunistically consume a warm speculative retrieval context (T7) bound to this exact
    // viewer, session, verified policy_epoch, latest committed turn, snapshot and normalised query text.
    // Skip when `heard` is present because a barge-in cut alters prior turn context vs speculative prefetch.
    const candidatePrefetch =
      policyEpoch != null && heard == null
        ? consumePrefetchedTalkContext({
            accountId: actor.accountId,
            sessionId: session.id,
            policyEpoch,
            lastTurnId: lastCommittedTurnId,
            text: validated.text,
          })
        : null;
    const prefetched =
      candidatePrefetch &&
      candidatePrefetch.policyEpoch === policyEpoch &&
      candidatePrefetch.pack.snapshotId === session.snapshot_id
        ? candidatePrefetch
        : null;

    const baseRetrieve = liveRetrieve();
    const baseLoadStyle = liveLoadStyle();
    // Content-free record of what this turn reused from the pause, returned for latency metrics.
    let warm: "none" | "context" | "plan" = "none";
    let turnEmbedQuery = embedQuery;
    let turnRetrieve: RetrieveFn = baseRetrieve;
    let turnLoadStyle = baseLoadStyle;

    if (prefetched) {
      const prefetchedLookupText = prefetched.lookupText;
      const expectedQuery = extractQuery(prefetched.lookupRaw);
      let skippedEmbed = false;

      turnEmbedQuery = async (text, embedOpts) => {
        if (normalisePrefetchText(text) === prefetchedLookupText) {
          skippedEmbed = true;
          return null;
        }
        return embedQuery(text, embedOpts);
      };

      turnRetrieve = async (tx, scope, query, queryEmbedding, retrieveOpts) => {
        const hasHistory = Boolean(retrieveOpts?.history?.length);
        const historyMatches = prefetched.contextDependent ? hasHistory : !hasHistory;
        const matchesPrefetch =
          historyMatches &&
          scope.accountId === actor.accountId &&
          scope.subjectId === session.subject_id &&
          scope.snapshotId === session.snapshot_id &&
          scope.policyEpoch === prefetched.policyEpoch &&
          prefetched.pack.snapshotId === scope.snapshotId &&
          normalisePrefetchText(query.raw) === prefetchedLookupText &&
          query.timeFrom === expectedQuery.timeFrom &&
          query.timeTo === expectedQuery.timeTo;
        if (matchesPrefetch) {
          if (warm === "none") warm = "context";
          return prefetched.pack;
        }
        let vector = queryEmbedding;
        if (skippedEmbed && vector === null) {
          skippedEmbed = false;
          vector = await embedQuery(query.raw, { signal: opts?.signal, deadlineMs: EMBED_MS, modelId: scope.embeddingModelId });
        }
        return baseRetrieve(tx, scope, query, vector, retrieveOpts);
      };

      turnLoadStyle = async (tx, ref) => {
        if (
          ref.subjectId === session.subject_id &&
          personaVersionId != null &&
          ref.personaVersionId === personaVersionId
        ) {
          return prefetched.style;
        }
        return baseLoadStyle(tx, ref);
      };
    }

    const router = talkRouter();
    const speculationScope = { accountId: actor.accountId, sessionId: session.id };
    // A barge-in turn rewrites the prior turn's context, so no speculation made before it can match.
    if (heard != null) cancelSpeculativePlan(speculationScope);
    const result = await runTurn(
      {
        router,
        plan: async (planInput, planOpts) => {
          const speculated = heard == null ? takeSpeculativePlan(speculationScope, planInput) : null;
          if (speculated) {
            const attempt = await awaitSpeculation(speculated, planOpts.signal, planOpts.deadlineMs);
            if (attempt.plan) warm = "plan";
            // A timed-out wait used the turn's planning budget: it ends like a planner timeout, without a second plan.
            if (attempt.plan || planOpts.signal.aborted || attempt.timedOut) return { plan: attempt.plan, provider: attempt.provider, model: attempt.model };
          }
          return planAnswer(router, planInput, planOpts);
        },
        triage: (triageInput, triageOpts) => triageTurn(router, triageInput, triageOpts),
        social: {
          reply: (socialInput, socialOpts) => composeSocialReply(router, socialInput, socialOpts),
          gap: (gapInput, gapOpts) => composeGapLine(router, gapInput, gapOpts),
        },
        compose: (composeInput, composeOpts) => composeAnswer(router, composeInput, composeOpts),
        clarify: (clarifyInput, clarifyOpts) => clarifyQuestion(router, clarifyInput, clarifyOpts),
        choose: (choiceInput, choiceOpts) => readChoice(router, choiceInput, choiceOpts),
        // Quote first (owner decision 2026-12-22, ADR 0016 §12): her lines are shown and spoken as soon as they are
        // ready; the narrator sentence is stored and sent after them when it has been drafted and checked.
        deferCompose: true,
        translate: (translateInput, translateOpts) => translateQuote(router, translateInput, translateOpts),
        blockReview: (reviewInput, reviewOpts) => reviewBlock(router, reviewInput, reviewOpts),
        embedQuery: turnEmbedQuery,
        retrieve: turnRetrieve,
        run: actorRun(actor),
        leases: leaseStore(),
        clock: { now: () => Date.now() },
        loadStyle: turnLoadStyle,
        deadlines: { retrieveMs: talkRetrieveMs() },
      },
      {
        accountId: actor.accountId,
        sessionId: session.id,
        requestId: validated.requestId,
        text: validated.text,
        locale: validated.locale,
        subjectLocale,
        viewerRelation: viewer.relation,
        viewerScope: viewer.scope,
        ...(heard ? { heard } : {}),
        listener: (event) => {
          if (event.type === "processing") turnId = event.turnId;
        },
      },
    );
    // One metadata line per turn: outcome and stage codes, so a slow or empty answer can be explained. Never text (invariant 7).
    console.info(
      "talk.turn",
      JSON.stringify({
        turnId: result.envelope.turnId,
        outcome: result.envelope.outcome,
        ...(result.abstainAt ? { abstainAt: result.abstainAt } : {}),
        ...(result.clarify ? { clarify: result.clarify } : {}),
        ...(result.compose ? { compose: result.compose } : {}),
        // A prefetched pack was searched with its own embedding, so only a cold turn can say this.
        ...(result.keywordOnly && warm === "none" ? { keywordOnly: true } : {}),
        planMs: result.timings?.plan ?? null,
      }),
    );
    if (opts?.signal?.aborted || result.cancelled) throw new ServiceError("conflict", "turn_cancelled");
    // Jev shadow monitor: off unless JEV_SHADOW_ENABLED=true. Fire and forget; it never changes the answer.
    startJevShadow(jevShadowConfig(process.env as Record<string, string>), validated.text, result.envelope.utterances);
    const hasListeners = Boolean(opts?.onEvent || opts?.onLine);
    const emitLine = (emittedTurnId: string, index: number, line: TalkViewLine) => {
      const payload: TalkLinePayload = { turnId: emittedTurnId, index, line };
      try {
        opts?.onEvent?.({ type: "line", ...payload });
      } catch {
        /* a listener must not alter the committed result */
      }
      try {
        opts?.onLine?.(payload);
      } catch {
        /* a listener must not alter the committed result */
      }
    };

    const utterances = result.envelope.utterances;
    const isAnswerOrPartial = result.envelope.outcome === "ANSWER" || result.envelope.outcome === "PARTIAL";
    const earlyEligible =
      hasListeners && result.route.kind !== "CRISIS" && isAnswerOrPartial && utterances.length > 0;

    let earlyCutIndex = -1;
    if (earlyEligible) {
      const freshSpeech = (result.lines ?? [])
        .filter((line) => !line.bridge)
        .map((line): TalkSpeechLine => ({
          text: line.text,
          voice: line.voice,
          speakText: line.speakText,
          caption: line.caption,
        }));
      if (freshSpeech.length > 0) {
        const previewMatched = matchSpeech(utterances, freshSpeech, validated.locale);
        earlyCutIndex = previewMatched.findIndex((item) => item.voice === "SPEAK");
      } else {
        earlyCutIndex = utterances.findIndex((item) => GROUNDED_LINE_KINDS.has(item.kind));
      }
    }

    const earlyRefs =
      earlyCutIndex >= 0
        ? uniqueRefs(utterances.slice(0, earlyCutIndex + 1).flatMap((item) => item.evidence))
        : uniqueRefs(utterances.flatMap((item) => item.evidence));
    const earlyRefKeys = new Set(earlyRefs.map((ref) => storyCitationKey(ref)));
    const restRefs =
      earlyCutIndex >= 0
        ? uniqueRefs(utterances.slice(earlyCutIndex + 1).flatMap((item) => item.evidence)).filter(
            (ref) => !earlyRefKeys.has(storyCitationKey(ref)),
          )
        : [];
    const suggestionUnitIds = result.suggestions.map((item) => item.unitId);

    // Kick off first-line evidence, secondary evidence, suggestion visibility and speech persistence
    // in parallel immediately after commit so R3 line-0 SSE can emit as soon as the first speakable
    // line's own citations and `turns.speech` are ready without waiting on slower secondary work.
    const earlyEvidencePromise =
      earlyRefs.length > 0 ? loadEvidence(actor, session, earlyRefs, validated.locale) : Promise.resolve<TalkEvidence[]>([]);
    const restEvidencePromise =
      restRefs.length > 0 ? loadEvidence(actor, session, restRefs, validated.locale) : Promise.resolve<TalkEvidence[]>([]);
    const visibleSuggestionsPromise = visibleUnits(actor, session, suggestionUnitIds);
    const speechPromise = speechPlanFor(actor, session.id, result, validated.locale);

    // Prevent unhandledRejection if Stage 1 aborts or rejects before Stage 2 awaits these promises.
    restEvidencePromise.catch(() => undefined);
    visibleSuggestionsPromise.catch(() => undefined);

    const emittedIndices = new Set<number>();
    let evidence: TalkEvidence[];
    let visibleSuggestions: Set<string>;
    let speechResult: SpeechPlanResult;

    if (earlyCutIndex >= 0) {
      const [earlyEvidence, resolvedSpeech] = await Promise.all([earlyEvidencePromise, speechPromise]);
      speechResult = resolvedSpeech;
      if (opts?.signal?.aborted) throw new ServiceError("conflict", "turn_cancelled");

      if (speechResult.persisted) {
        const matched = matchSpeech(utterances, speechResult.plan.lines, speechResult.plan.locale);
        const firstSpeakIndex = matched.findIndex((item) => item.voice === "SPEAK");
        if (firstSpeakIndex >= 0 && firstSpeakIndex <= earlyCutIndex) {
          const speakCandidate = TalkLineSchema.safeParse(
            buildTalkLine(utterances[firstSpeakIndex]!, matched[firstSpeakIndex]!, earlyEvidence),
          );
          // Fail closed unless the first speakable line itself is schema-valid and citation-verified.
          if (speakCandidate.success && isLineStreamable(speakCandidate.data, speechResult.persisted)) {
            for (let index = 0; index <= firstSpeakIndex; index += 1) {
              if (opts?.signal?.aborted) throw new ServiceError("conflict", "turn_cancelled");
              const parsedLine =
                index === firstSpeakIndex
                  ? speakCandidate
                  : TalkLineSchema.safeParse(buildTalkLine(utterances[index]!, matched[index]!, earlyEvidence));
              if (!parsedLine.success || !isLineStreamable(parsedLine.data, speechResult.persisted)) continue;
              emitLine(result.envelope.turnId, index, parsedLine.data);
              emittedIndices.add(index);
            }
          }
        }
      }

      const [restEvidence, resolvedVisibleSuggestions] = await Promise.all([
        restEvidencePromise,
        visibleSuggestionsPromise,
      ]);
      evidence = [...earlyEvidence, ...restEvidence];
      visibleSuggestions = resolvedVisibleSuggestions;
    } else {
      const [allEvidence, resolvedVisibleSuggestions, resolvedSpeech] = await Promise.all([
        earlyEvidencePromise,
        visibleSuggestionsPromise,
        speechPromise,
      ]);
      evidence = allEvidence;
      visibleSuggestions = resolvedVisibleSuggestions;
      speechResult = resolvedSpeech;
    }

    if (opts?.signal?.aborted) throw new ServiceError("conflict", "turn_cancelled");
    const visibleUnitIds = [...new Set([...visibleSuggestions, ...evidence.map((item) => item.unitId)])];
    const originalClip = await loadOriginalClip(actor, session, result.envelope, speechResult.plan.locale);
    const view = toTalkView({
      envelope: result.envelope,
      speech: speechResult.plan.lines,
      evidence,
      suggestions: result.suggestions,
      visibleUnitIds,
      locale: speechResult.plan.locale,
      safety: result.route.kind === "CRISIS" ? "CRISIS" : "NONE",
      ...(originalClip ? { originalClip } : {}),
    });
    const parsed = TalkAnswerViewSchema.safeParse({ ...view, warm });
    if (!parsed.success) throw new ServiceError("invalid", "invalid_view");
    // Emit any remaining verified, citation-resolved and speech-persisted lines not already streamed
    // during Stage 1 before returning the complete answer envelope.
    if (speechResult.persisted && parsed.data.safety !== "CRISIS" && hasListeners) {
      for (let index = 0; index < parsed.data.lines.length; index += 1) {
        if (emittedIndices.has(index)) continue;
        if (opts?.signal?.aborted) throw new ServiceError("conflict", "turn_cancelled");
        const line = parsed.data.lines[index]!;
        if (!isLineStreamable(line, speechResult.persisted)) continue;
        emitLine(parsed.data.turnId, index, line);
      }
    }
    // Quote first: her lines are out. When the narrator sentence comes back checked, it is stored once, appended after
    // her lines (their indices and audio unchanged), and sent as the next line. Any failure leaves her answer as it is.
    if (result.narrator && speechResult.persisted && parsed.data.safety !== "CRISIS" && !opts?.signal?.aborted) {
      const amendedView = await amendWithNarrator({
        actor,
        sessionId: session.id,
        narrator: result.narrator,
        original: result.envelope,
        plan: speechResult.plan,
        signal: opts?.signal,
        build: (envelope, speech) =>
          TalkAnswerViewSchema.safeParse({
            ...toTalkView({
              envelope,
              speech,
              evidence,
              suggestions: result.suggestions,
              visibleUnitIds,
              locale: speechResult.plan.locale,
              safety: "NONE",
              ...(originalClip ? { originalClip } : {}),
            }),
            warm,
          }),
      });
      if (amendedView) {
        for (let index = parsed.data.lines.length; index < amendedView.lines.length; index += 1) {
          const line = amendedView.lines[index]!;
          if (hasListeners && isLineStreamable(line, true)) emitLine(amendedView.turnId, index, line);
        }
        return amendedView;
      }
    }
    return parsed.data;
  } finally {
    settled = true;
    opts?.signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * The cited span from one of the listener's answers, with a little context.
 * The span is checked against the unit text. A span that does not fit the text is not found.
 */
export async function readTalkSource(
  actor: ServiceActor,
  sessionId: string,
  unitId: string,
  span: { charStart: number; charEnd: number },
  locale: "en" | "vi" = "en",
  opts: { full?: boolean } = {},
): Promise<TalkSourceDetail> {
  if (!Number.isInteger(span.charStart) || !Number.isInteger(span.charEnd) || span.charStart < 0 || span.charEnd <= span.charStart) {
    throw new ServiceError("invalid", "invalid_span");
  }
  const session = await loadSession(actor, sessionId);
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");
  const id = UuidSchema.parse(unitId);
  const detail = await withActor(actor, async (tx) => {
    const unit = await tx
      .selectFrom("retrieval_units")
      .select(["id", "text", "time_from", "source_segment_ids"])
      .where("id", "=", id)
      .where("snapshot_id", "=", session.snapshot_id)
      .where("subject_id", "=", session.subject_id)
      .where("state", "=", "ACTIVE")
      .executeTakeFirst();
    if (!unit?.text) return null;
    const excerpt = storyWindow(unit.text, span.charStart, span.charEnd);
    const cited = spanExcerpt(unit.text, span.charStart, span.charEnd);
    if (!excerpt) return null;
    const segmentId = unit.source_segment_ids[0];
    let title: string | null = null;
    let written: string | null = null;
    let assetId: string | null = null;
    if (segmentId) {
      const meta = await sql<{ asset_id: string; source_date_text: string | null; metadata_json: unknown }>`
        select a.id as asset_id, a.source_date_text, v.metadata_json
        from segments s
        join assets a on a.id = s.asset_id
        left join lateral (
          select metadata_json from asset_versions
          where asset_id = s.asset_id
          order by version desc
          limit 1
        ) v on true
        where s.id = ${segmentId}
      `.execute(tx);
      title = readTitle(meta.rows[0]?.metadata_json);
      written = meta.rows[0]?.source_date_text ?? null;
      assetId = meta.rows[0]?.asset_id ?? null;
    }
    const date = storyDate(written, unit.time_from);
    const storyId = citationStoryId(assetId);
    const storyText = opts.full ? citationStoryText(unit.text) : undefined;
    return TalkSourceDetailSchema.parse({
      label: storyLabel(title, locale),
      excerpt,
      ...(date ? { date } : {}),
      ...(cited ? { cited } : {}),
      ...(storyId ? { storyId } : {}),
      ...(storyText ? { storyText } : {}),
    });
  });
  if (!detail) throw new ServiceError("not_found", "story_not_found");
  return detail;
}

function voiceDeps(actor: ServiceActor, workspaceId: string): VoiceDeps {
  sharedKeys ??= liveKeyStateStore(redisKeyNamespace());
  const usage: UsageSink = {
    async record(event: UsageEvent) {
      await withActor(actor, (tx) =>
        tx
          .insertInto("speech_usage")
          .values({
            workspace_id: workspaceId,
            account_id: actor.accountId,
            provider: event.provider,
            key_fp: event.keyFp,
            feature: event.feature,
            units: String(event.units),
            unit_kind: event.unitKind,
            status: event.status,
            request_id: event.requestId ?? null,
          })
          .execute(),
      ).catch(() => undefined);
    },
  };
  return { state: sharedKeys, usage, env: process.env };
}

function filenameFor(mime: string): string {
  if (mime.includes("wav")) return "question.wav";
  if (mime.includes("mp4") || mime.includes("m4a")) return "question.m4a";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "question.mp3";
  return "question.webm";
}

export async function transcribeTalk(
  actor: ServiceActor,
  sessionId: string,
  bytes: Uint8Array,
  contentType: string,
  locale: "en" | "vi",
): Promise<TalkTranscript> {
  const session = await loadSession(actor, sessionId);
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state !== "open") throw new ServiceError("forbidden", gate.state === "unpublished" ? "talk_unpublished" : "talk_closed");
  const audio = inspectTalkAudio(bytes, contentType);
  if (!audio.ok) throw new ServiceError("invalid", audio.code);
  rejectMock();
  const transcriber = runtime.transcriber ?? createTranscriber(voiceDeps(actor, session.workspace_id));
  let text = "";
  try {
    const result = await transcriber.transcribe(
      { bytes, mime: audio.mime, filename: filenameFor(audio.mime), durationMs: audio.durationMs },
      { language: locale },
    );
    text = result.text.trim();
  } catch {
    throw new ServiceError("invalid", "transcript_unavailable");
  }
  const parsed = TalkTranscriptSchema.safeParse({ text: text.slice(0, 500) });
  if (!parsed.success) throw new ServiceError("invalid", "empty_transcript");
  return parsed.data;
}



/**
 * Speculative retrieval (`T7`) plus speculative planning (owner decision 2026-12-09). After the warm pack is
 * stored, the planner starts on it so the real turn can reuse the plan when the final question, pack and
 * context match. `keepAlive` lets the route hold the function open until the speculation settles.
 * Skipped for relative-date questions, whose pack the turn re-ranks by an anchor date first.
 */
export async function speculateTalkTurn(
  actor: ServiceActor,
  sessionId: string,
  input: unknown,
  opts?: { signal?: AbortSignal; keepAlive?: (pending: Promise<unknown>) => void },
): Promise<TalkPrefetchResponse> {
  return prefetchTalkContext(actor, sessionId, input, {
    ...(opts?.signal ? { signal: opts.signal } : {}),
    onWarm: (warm: WarmTalkContext) => {
      if (warm.pack.units.length === 0 || relativeRequest(warm.text)) return;
      const context = warm.contextDependent ? historyBlock(warm.history) : "";
      const planInput = { question: warm.text, pack: warm.pack, context };
      const router = talkRouter();
      const pending = startSpeculativePlan({ accountId: warm.accountId, sessionId: warm.sessionId }, planInput, (signal) =>
        planAnswer(router, planInput, { signal, deadlineMs: PLAN_MS }),
      );
      opts?.keepAlive?.(pending);
    },
  });
}
