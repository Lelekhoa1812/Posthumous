import {
  ConversationUnavailable,
  loadApprovedStyle,
  retrieve,
  runTurn,
  startConversation,
  type OutputLine,
} from "@posthumous/answer";
import {
  TalkAnswerViewSchema,
  TalkGateSchema,
  TalkOpenRequestSchema,
  TalkOpenResponseSchema,
  TalkSourceDetailSchema,
  TalkTranscriptSchema,
  TalkTurnRequestSchema,
  UuidSchema,
  type TalkAnswerView,
  type TalkGate,
  type TalkOpenResponse,
  type TalkSourceDetail,
  type TalkTranscript,
} from "@posthumous/contracts";
import { sql, withActor, type Tx } from "@posthumous/db";
import { DEFAULT_EMBEDDING_MODEL_ID } from "@posthumous/memory";
import { RedisStateStore, createRouter, embed, type Router } from "@posthumous/router";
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
  RedisKeyStateStore,
  VoiceError,
  createTranscriber,
  type Transcriber,
  type UsageEvent,
  type UsageSink,
  type VoiceDeps,
} from "@posthumous/voice";
import { inspectTalkAudio } from "./talk-audio";
import { talkAccess } from "./talk-access";
import { storyDate, storyExcerpt, storyLabel, toTalkView, type TalkEvidence } from "./talk-view";
import { ServiceError } from "./errors";
import type { ServiceActor } from "./types";

type TalkRuntime = {
  router?: Router;
  embedQuery?: (text: string, opts: { signal?: AbortSignal; deadlineMs: number }) => Promise<number[] | null>;
  transcriber?: Transcriber;
  leases?: LeaseStore;
};

let runtime: TalkRuntime = {};
let sharedRouter: Router | null = null;
let sharedStore: RedisStateStore | null = null;
let sharedLeases: LeaseStore | null = null;
let sharedKeys: RedisKeyStateStore | null = null;

/** Tests inject a named fake router. Production leaves this unset and uses Redis. */
export function configureTalkRuntimeForTests(next: TalkRuntime): void {
  runtime = next;
  sharedRouter = null;
}

function rejectMock(): void {
  if (process.env.NODE_ENV === "production" && (runtime.router || runtime.embedQuery || runtime.transcriber || runtime.leases)) {
    throw new Error("mock adapters are rejected");
  }
}

function stateStore(): RedisStateStore {
  sharedStore ??= new RedisStateStore(redisKeyNamespace());
  return sharedStore;
}

function talkRouter(): Router {
  rejectMock();
  if (runtime.router) return runtime.router;
  const env = process.env as Record<string, string>;
  sharedRouter ??= createRouter({ store: stateStore(), env });
  return sharedRouter;
}

async function embedQuery(text: string, opts: { signal?: AbortSignal; deadlineMs: number }): Promise<number[] | null> {
  rejectMock();
  if (runtime.embedQuery) return runtime.embedQuery(text, opts);
  try {
    const result = await embed(
      { store: stateStore(), env: process.env as Record<string, string> },
      {
        modelId: DEFAULT_EMBEDDING_MODEL_ID,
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
  "audio_type",
  "audio_too_large",
  "audio_too_long",
  "audio_too_short",
  "audio_duration_unknown",
  "empty_transcript",
  "transcript_unavailable",
  "request_conflict",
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

type SessionRow = { id: string; subject_id: string; snapshot_id: string; workspace_id: string };

async function loadSession(actor: ServiceActor, sessionId: string): Promise<SessionRow> {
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

async function readPublished(tx: Tx, snapshotId: string | null): Promise<boolean> {
  if (!snapshotId) return false;
  const snap = await tx.selectFrom("snapshots").select("status").where("id", "=", snapshotId).executeTakeFirst();
  return snap?.status === "PUBLISHED";
}

export async function getTalkGate(actor: ServiceActor, input: { subjectId: string }): Promise<TalkGate> {
  const subjectId = UuidSchema.parse(input.subjectId);
  return withActor(actor, async (tx) => {
    const subject = await tx
      .selectFrom("subjects")
      .select(["id", "workspace_id", "display_name", "active_snapshot_id"])
      .where("id", "=", subjectId)
      .executeTakeFirst();
    if (!subject) throw new ServiceError("not_found", "subject_not_found");
    const roles = await tx
      .selectFrom("memberships")
      .select("role")
      .where("account_id", "=", actor.accountId)
      .where("workspace_id", "=", subject.workspace_id)
      .where((eb) => eb.or([eb("subject_id", "is", null), eb("subject_id", "=", subjectId)]))
      .where("status", "=", "ACTIVE")
      .where("revoked_at", "is", null)
      .execute();
    const grants = await tx
      .selectFrom("grants")
      .select(["action", "revoked_at", "valid_from", "expires_at"])
      .where("grantee_account_id", "=", actor.accountId)
      .where("subject_id", "=", subjectId)
      .execute();
    const state = talkAccess({
      roles: roles.map((row) => row.role),
      grants: grants.map((row) => ({
        action: row.action,
        revokedAt: row.revoked_at,
        validFrom: row.valid_from,
        expiresAt: row.expires_at,
      })),
      now: new Date(),
      published: await readPublished(tx, subject.active_snapshot_id),
    });
    return TalkGateSchema.parse({ state, subjectId, displayName: subject.display_name });
  });
}

export async function openTalk(actor: ServiceActor, subjectId: string, input: unknown): Promise<TalkOpenResponse> {
  const validated = TalkOpenRequestSchema.parse(input);
  const gate = await getTalkGate(actor, { subjectId });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");
  try {
    const opened = await startConversation(
      { run: actorRun(actor) },
      { accountId: actor.accountId, subjectId: gate.subjectId, mode: "MEMORIAL_TEXT" },
    );
    return TalkOpenResponseSchema.parse({
      sessionId: opened.sessionId,
      locale: validated.locale,
      displayName: gate.displayName,
    });
  } catch (err) {
    if (err instanceof ConversationUnavailable) throw new ServiceError("forbidden", "talk_unavailable");
    throw err;
  }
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

export async function cancelTalkTurn(actor: ServiceActor, sessionId: string): Promise<{ status: "cancelled" | "cancelling" | "not_processing" }> {
  const session = await loadSession(actor, sessionId);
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

async function evidenceFor(tx: Tx, session: SessionRow, segmentId: string, locale: "en" | "vi"): Promise<TalkEvidence | null> {
  const unit = await sql<{ id: string; text: string; time_from: Date | null }>`
    select id::text as id, text, time_from
    from retrieval_units
    where subject_id = ${session.subject_id}
      and snapshot_id = ${session.snapshot_id}
      and state = 'ACTIVE'
      and ${segmentId} = any(source_segment_ids)
    limit 1
  `.execute(tx);
  const row = unit.rows[0];
  if (!row?.text) return null;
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
    where s.id = ${segmentId}
  `.execute(tx);
  const info = meta.rows[0];
  const date = storyDate(info?.source_date_text, row.time_from);
  return {
    segmentId,
    unitId: row.id,
    label: storyLabel(readTitle(info?.metadata_json), locale),
    text: row.text,
    ...(date ? { date } : {}),
  };
}

async function loadEvidence(actor: ServiceActor, session: SessionRow, segmentIds: string[], locale: "en" | "vi"): Promise<TalkEvidence[]> {
  const ids = segmentIds.filter((id) => UuidSchema.safeParse(id).success);
  if (ids.length === 0) return [];
  return withActor(actor, async (tx) => {
    const out: TalkEvidence[] = [];
    for (const segmentId of ids) {
      const item = await evidenceFor(tx, session, segmentId, locale);
      if (item) out.push(item);
    }
    return out;
  });
}

async function visibleUnits(actor: ServiceActor, session: SessionRow, unitIds: string[]): Promise<Set<string>> {
  const ids = unitIds.filter((id) => UuidSchema.safeParse(id).success);
  if (ids.length === 0) return new Set();
  const rows = await withActor(actor, (tx) =>
    tx
      .selectFrom("retrieval_units")
      .select("id")
      .where("snapshot_id", "=", session.snapshot_id)
      .where("subject_id", "=", session.subject_id)
      .where("state", "=", "ACTIVE")
      .where("id", "in", ids)
      .execute(),
  );
  return new Set(rows.map((row) => row.id));
}

export async function runTalkTurn(
  actor: ServiceActor,
  sessionId: string,
  input: unknown,
  opts?: { signal?: AbortSignal },
): Promise<TalkAnswerView> {
  const validated = TalkTurnRequestSchema.parse(input);
  const session = await loadSession(actor, sessionId);
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");
  const subject = await withActor(actor, (tx) =>
    tx.selectFrom("subjects").select("locale").where("id", "=", session.subject_id).executeTakeFirst(),
  );
  const subjectLocale = subject?.locale?.startsWith("vi") ? "vi" : subject?.locale?.startsWith("en") ? "en" : null;
  let turnId: string | null = null;
  let settled = false;
  const onAbort = () => {
    if (!settled) void stopInFlight(actor, session.id, turnId);
  };
  opts?.signal?.addEventListener("abort", onAbort);
  try {
    if (opts?.signal?.aborted) throw new ServiceError("conflict", "turn_cancelled");
    const result = await runTurn(
      {
        router: talkRouter(),
        embedQuery,
        retrieve,
        run: actorRun(actor),
        leases: leaseStore(),
        clock: { now: () => Date.now() },
        loadStyle: loadApprovedStyle,
      },
      {
        accountId: actor.accountId,
        sessionId: session.id,
        requestId: validated.requestId,
        text: validated.text,
        locale: validated.locale,
        subjectLocale,
        listener: (event) => {
          if (event.type === "processing") turnId = event.turnId;
        },
      },
    );
    if (opts?.signal?.aborted || result.cancelled) throw new ServiceError("conflict", "turn_cancelled");
    const speech = (result.lines ?? []).filter((line: OutputLine) => !line.bridge);
    const segmentIds = result.envelope.utterances.flatMap((item) => item.evidence.map((ref) => ref.segmentId));
    const evidence = await loadEvidence(actor, session, segmentIds, validated.locale);
    const visible = await visibleUnits(actor, session, [
      ...evidence.map((item) => item.unitId),
      ...result.suggestions.map((item) => item.unitId),
    ]);
    const view = toTalkView({
      envelope: result.envelope,
      speech,
      evidence,
      suggestions: result.suggestions,
      visibleUnitIds: [...visible],
      locale: validated.locale,
    });
    const parsed = TalkAnswerViewSchema.safeParse(view);
    if (!parsed.success) throw new ServiceError("invalid", "invalid_view");
    return parsed.data;
  } finally {
    settled = true;
    opts?.signal?.removeEventListener("abort", onAbort);
  }
}

export async function readTalkSource(
  actor: ServiceActor,
  sessionId: string,
  unitId: string,
  locale: "en" | "vi" = "en",
): Promise<TalkSourceDetail> {
  const session = await loadSession(actor, sessionId);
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
    const segmentId = unit.source_segment_ids[0];
    let title: string | null = null;
    let written: string | null = null;
    if (segmentId) {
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
        where s.id = ${segmentId}
      `.execute(tx);
      title = readTitle(meta.rows[0]?.metadata_json);
      written = meta.rows[0]?.source_date_text ?? null;
    }
    const excerpt = storyExcerpt(unit.text);
    if (!excerpt) return null;
    const date = storyDate(written, unit.time_from);
    return TalkSourceDetailSchema.parse({
      label: storyLabel(title, locale),
      excerpt,
      ...(date ? { date } : {}),
    });
  });
  if (!detail) throw new ServiceError("not_found", "story_not_found");
  return detail;
}

function voiceDeps(actor: ServiceActor, workspaceId: string): VoiceDeps {
  sharedKeys ??= new RedisKeyStateStore(redisKeyNamespace());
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
  if (mime.includes("ogg")) return "question.ogg";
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
  } catch (err) {
    if (err instanceof VoiceError || err instanceof Error) throw new ServiceError("invalid", "transcript_unavailable");
    throw new ServiceError("invalid", "transcript_unavailable");
  }
  const parsed = TalkTranscriptSchema.safeParse({ text: text.slice(0, 500) });
  if (!parsed.success) throw new ServiceError("invalid", "empty_transcript");
  return parsed.data;
}
