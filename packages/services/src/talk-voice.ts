import { thinkingCue } from "@posthumous/answer";
import { TalkCueRequestSchema, TalkLineAudioRequestSchema, loadLimits } from "@posthumous/contracts";
import { sql, withActor, type Tx } from "@posthumous/db";
import { speechSegments, splitSpeechChunks, spokenText } from "@posthumous/voice";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { mapPgError } from "./pg-errors";
import { getTalkGate, loadSession } from "./talk";
import { activeFishVoice } from "./talk-voice-access";
import { matchSpeech, parseStoredSpeech } from "./talk-view";
import { speakMemorialSpoken, streamMemorialSpokenPcm } from "./voice";
import type { ServiceActor } from "./types";

/** Speech rate used for the quota estimate. The person's own rate is not stored yet, so every line uses this one. */
export const ESTIMATE_WORDS_PER_MINUTE = 150;

export type TalkLineAudio = {
  bytes: Uint8Array;
  mime: "audio/wav";
  aiLabel: true;
  /** Provenance headers for this clip (ADR 0007, provenance amendment). The bytes already carry the same disclosure. */
  headers: Record<string, string>;
  durationMs: number;
  segmentCount: number;
  gapAfterMs: number;
};

export type TalkLinePcmStream = {
  stream: ReadableStream<Uint8Array>;
  mime: "audio/wav";
  aiLabel: true;
  /** Provenance headers for this stream (ADR 0007, provenance amendment). The leading WAV header carries the same disclosure in LIST/INFO. */
  headers: Record<string, string>;
  sampleRate: number;
  segmentCount: number;
  gapAfterMs: number;
  cached: boolean;
  /** Resolves once the stream finishes and any overrun seconds delta has been recorded. Never rejects. */
  done: Promise<{ durationMs: number; completed: boolean }>;
};

type CommittedUtterance = { text: string; kind: string };

/** The utterances of a committed envelope. Accepts both stored shapes, as the answer ledger does. */
function committedUtterances(raw: unknown): { turnId: string; utterances: CommittedUtterance[] } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const nested = record.envelope && typeof record.envelope === "object" && !Array.isArray(record.envelope) ? (record.envelope as Record<string, unknown>) : null;
  const envelope = nested && Array.isArray(nested.utterances) ? nested : Array.isArray(record.utterances) ? record : null;
  if (!envelope || typeof envelope.turnId !== "string" || !Array.isArray(envelope.utterances)) return null;
  const utterances: CommittedUtterance[] = [];
  for (const item of envelope.utterances) {
    if (!item || typeof item !== "object") return null;
    const utterance = item as { text?: unknown; kind?: unknown };
    if (typeof utterance.text !== "string" || typeof utterance.kind !== "string") return null;
    utterances.push({ text: utterance.text, kind: utterance.kind });
  }
  return { turnId: envelope.turnId, utterances };
}

/** Whole seconds the spoken text should take at the estimate rate. At least one second. */
export function estimateSeconds(spoken: string): number {
  const words = spoken.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil((words / ESTIMATE_WORDS_PER_MINUTE) * 60));
}

/** Start of the current UTC day. The viewer's daily voice allowance resets at this boundary. */
function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Serialises daily voice-quota checks per account within the current transaction so concurrent audio/cue requests
 * cannot overrun `synthetic_voice_minutes_per_viewer_day`. Skips silently on unit-test mock transactions that omit
 * Kysely's raw SQL executor.
 */
async function lockVoiceQuota(tx: Tx, accountId: string): Promise<void> {
  if (typeof (tx as { executeQuery?: unknown }).executeQuery !== "function") return;
  await sql`select pg_advisory_xact_lock(hashtext('talk_voice_quota'), hashtext(${accountId}))`.execute(tx);
}

async function recordSpeechSeconds(
  tx: Tx,
  input: { workspaceId: string; accountId: string; provider: string; keyFp: string; seconds: number },
): Promise<void> {
  await tx
    .insertInto("speech_usage")
    .values({
      workspace_id: input.workspaceId,
      account_id: input.accountId,
      provider: input.provider,
      key_fp: input.keyFp,
      feature: "tts",
      units: String(input.seconds),
      unit_kind: "audio_seconds",
      status: "OK",
      request_id: null,
    })
    .execute();
}

/** Synthetic voice seconds this account has already been played today, across all memorials. */
async function audioSecondsToday(tx: Tx, accountId: string, now: Date): Promise<number> {
  const dayStart = utcDayStart(now);
  const rows = await tx
    .selectFrom("speech_usage")
    .select(["units", "created_at"])
    .where("account_id", "=", accountId)
    .where("feature", "=", "tts")
    .where("unit_kind", "=", "audio_seconds")
    .where("created_at", ">=", dayStart)
    .execute();
  return rows.reduce((sum, row) => (new Date(row.created_at).getTime() >= dayStart.getTime() ? sum + Number(row.units) : sum), 0);
}

function rethrow(err: unknown): never {
  if (err instanceof ServiceError) throw err;
  throw mapPgError(err);
}

async function reserveSpeechQuota(
  actor: ServiceActor,
  voice: { workspaceId: string; ref: { provider: string; keyFp: string } },
  estimate: number,
): Promise<void> {
  const now = new Date();
  const allowanceSeconds = loadLimits().limits.synthetic_voice_minutes_per_viewer_day * 60;
  await withActor(actor, async (tx) => {
    await lockVoiceQuota(tx, actor.accountId);
    const used = await audioSecondsToday(tx, actor.accountId, now);
    if (used + estimate > allowanceSeconds) throw new ServiceError("conflict", "voice_quota_exceeded");
    // Reserve the estimated seconds atomically under the per-account advisory lock before calling Fish.
    await recordSpeechSeconds(tx, {
      workspaceId: voice.workspaceId,
      accountId: actor.accountId,
      provider: voice.ref.provider,
      keyFp: voice.ref.keyFp,
      seconds: estimate,
    });
  }).catch(rethrow);
}

async function prepareTalkLineSpeech(actor: ServiceActor, input: unknown) {
  const request = TalkLineAudioRequestSchema.parse(input);
  const session = await loadSession(actor, request.sessionId);
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");

  const turn = await withActor(actor, (tx) =>
    tx
      .selectFrom("turns")
      .select(["state", "output_envelope", "speech"])
      .where("id", "=", request.turnId)
      .where("session_id", "=", session.id)
      .executeTakeFirst(),
  ).catch(rethrow);
  if (!turn || turn.state !== "COMMITTED") throw new ServiceError("not_found", "turn_unknown");
  const committed = committedUtterances(turn.output_envelope);
  if (!committed || committed.turnId !== request.turnId) throw new ServiceError("not_found", "turn_unknown");
  if (request.lineIndex >= committed.utterances.length) throw new ServiceError("not_found", "line_not_found");

  const stored = parseStoredSpeech(turn.speech);
  const listened = stored ? matchSpeech(committed.utterances, stored.lines, stored.locale)[request.lineIndex] : undefined;
  if (!listened || listened.voice !== "SPEAK" || !listened.speakText) throw new ServiceError("forbidden", "line_not_speakable");
  const spoken = spokenText(listened.speakText, listened.language);
  if (!spoken) throw new ServiceError("forbidden", "line_not_speakable");
  let textForEstimate = spoken;
  if (request.segment !== undefined) {
    const segments = speechSegments(splitSpeechChunks(spoken));
    const picked = segments[request.segment];
    if (!picked) throw new ServiceError("not_found", "segment_not_found");
    textForEstimate = picked.chunks.map((chunk) => chunk.text).join(" ");
  }
  const estimate = estimateSeconds(textForEstimate);

  const voice = await withActor(actor, async (tx) => {
    try {
      await requireAbac(tx, actor.accountId, session.subject_id, "memorial_voice", {
        action: "talk.line_audio",
        targetType: "turn",
        targetId: request.turnId,
      });
    } catch (err) {
      if (err instanceof ServiceError && err.code === "forbidden") throw new ServiceError("forbidden", "voice_not_permitted");
      throw err;
    }
    const active = await activeFishVoice(tx, session.subject_id);
    if (!active) throw new ServiceError("conflict", "voice_unavailable");
    return active;
  }).catch(rethrow);

  return { request, session, language: listened.language, spoken, estimate, voice };
}

/**
 * Audio for one SPEAK line of a committed turn.
 * The text comes from the stored speech plan of that turn, never from the request. The request names the session, the turn and the line index.
 * Refusal codes: talk_closed, talk_unpublished (gate); turn_unknown (no committed turn for this session);
 * line_not_found; line_not_speakable (the listener's view of the line is text-only);
 * voice_not_permitted (ABAC); voice_unavailable (not exactly one active Fish voice); voice_quota_exceeded (daily allowance).
 * Audio is always labelled AI and is never a free-text endpoint.
 */
export async function speakTalkLine(actor: ServiceActor, input: unknown): Promise<TalkLineAudio> {
  const { request, session, language, spoken, estimate, voice } = await prepareTalkLineSpeech(actor, input);

  const audio = await speakMemorialSpoken(actor, {
    workspaceId: voice.workspaceId,
    subjectId: session.subject_id,
    replicaId: voice.replicaId,
    ref: voice.ref,
    fishModel: voice.fishModel,
    spoken,
    language,
    ...(request.segment === undefined ? {} : { segment: request.segment }),
    onCacheMiss: () => reserveSpeechQuota(actor, voice, estimate),
  });

  // Actual seconds when the WAV could be measured, otherwise the estimate. Append only any overrun above the reservation on cache misses.
  const durationMs = audio.durationMs > 0 ? audio.durationMs : estimate * 1000;
  if (!audio.cacheHit) {
    const actualSeconds = Math.ceil(durationMs / 1000);
    if (actualSeconds > estimate) {
      await withActor(actor, (tx) =>
        recordSpeechSeconds(tx, {
          workspaceId: voice.workspaceId,
          accountId: actor.accountId,
          provider: voice.ref.provider,
          keyFp: voice.ref.keyFp,
          seconds: actualSeconds - estimate,
        }),
      ).catch(rethrow);
    }
  }

  return {
    bytes: audio.bytes,
    mime: audio.mime,
    aiLabel: true,
    headers: audio.headers,
    durationMs,
    segmentCount: audio.segmentCount,
    gapAfterMs: audio.gapAfterMs,
  };
}

/**
 * Streaming PCM WAV audio for one SPEAK line (or segment) of a committed turn.
 * Enforces the identical gate, committed-turn SPEAK-only rule, ABAC permission, active Fish voice check and
 * concurrency-safe daily quota reservation as `speakTalkLine`, then streams normalised 24 kHz PCM behind a
 * `LIST/INFO`-tagged RIFF/WAVE header. Any positive actual-vs-estimate duration overrun is appended once the stream settles.
 */
export async function streamTalkLinePcm(
  actor: ServiceActor,
  input: unknown,
  opts?: { signal?: AbortSignal },
): Promise<TalkLinePcmStream> {
  const { request, session, language, spoken, estimate, voice } = await prepareTalkLineSpeech(actor, input);

  const streamed = await streamMemorialSpokenPcm(actor, {
    workspaceId: voice.workspaceId,
    subjectId: session.subject_id,
    replicaId: voice.replicaId,
    ref: voice.ref,
    fishModel: voice.fishModel,
    spoken,
    language,
    ...(request.segment === undefined ? {} : { segment: request.segment }),
    ...(opts?.signal ? { signal: opts.signal } : {}),
    onCacheMiss: () => reserveSpeechQuota(actor, voice, estimate),
  });

  const done = streamed.done
    .then(async (result) => {
      const durationMs = result.durationMs > 0 ? result.durationMs : estimate * 1000;
      if (!streamed.cached) {
        const actualSeconds = Math.ceil(durationMs / 1000);
        if (actualSeconds > estimate) {
          await withActor(actor, (tx) =>
            recordSpeechSeconds(tx, {
              workspaceId: voice.workspaceId,
              accountId: actor.accountId,
              provider: voice.ref.provider,
              keyFp: voice.ref.keyFp,
              seconds: actualSeconds - estimate,
            }),
          ).catch(() => undefined);
        }
      }
      return { durationMs, completed: result.completed };
    })
    .catch(() => ({ durationMs: estimate * 1000, completed: false }));

  return {
    stream: streamed.stream,
    mime: streamed.mime,
    aiLabel: true,
    headers: streamed.headers,
    sampleRate: streamed.sampleRate,
    segmentCount: streamed.segmentCount,
    gapAfterMs: streamed.gapAfterMs,
    cached: streamed.cached,
    done,
  };
}

/**
 * Audio for one thinking cue (mission C8, user decision 2026-12-02 and 2026-12-04).
 * The words come from the fixed catalogue by position, never from the request. The same gates as a line apply: talk open,
 * memorial_voice ABAC, exactly one active Fish voice, and the viewer's daily allowance. The clip is cached per voice, so only
 * the first play of each cue per voice reaches the provider. Always labelled AI.
 * Refusal codes: talk_closed, talk_unpublished, voice_not_permitted, voice_unavailable, voice_quota_exceeded.
 */
export async function speakTalkCue(actor: ServiceActor, input: unknown): Promise<TalkLineAudio> {
  const request = TalkCueRequestSchema.parse(input);
  const session = await loadSession(actor, request.sessionId);
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");

  const spoken = spokenText(thinkingCue(request.locale, request.cueIndex), request.locale);
  if (!spoken) throw new ServiceError("forbidden", "line_not_speakable");
  const estimate = estimateSeconds(spoken);

  const voice = await withActor(actor, async (tx) => {
    try {
      await requireAbac(tx, actor.accountId, session.subject_id, "memorial_voice", {
        action: "talk.cue_audio",
        targetType: "session",
        targetId: request.sessionId,
      });
    } catch (err) {
      if (err instanceof ServiceError && err.code === "forbidden") throw new ServiceError("forbidden", "voice_not_permitted");
      throw err;
    }
    const active = await activeFishVoice(tx, session.subject_id);
    if (!active) throw new ServiceError("conflict", "voice_unavailable");
    return active;
  }).catch(rethrow);

  const audio = await speakMemorialSpoken(actor, {
    workspaceId: voice.workspaceId,
    subjectId: session.subject_id,
    replicaId: voice.replicaId,
    ref: voice.ref,
    fishModel: voice.fishModel,
    spoken,
    language: request.locale,
    onCacheMiss: () => reserveSpeechQuota(actor, voice, estimate),
  });

  const durationMs = audio.durationMs > 0 ? audio.durationMs : estimate * 1000;
  if (!audio.cacheHit) {
    const actualSeconds = Math.ceil(durationMs / 1000);
    if (actualSeconds > estimate) {
      await withActor(actor, (tx) =>
        recordSpeechSeconds(tx, {
          workspaceId: voice.workspaceId,
          accountId: actor.accountId,
          provider: voice.ref.provider,
          keyFp: voice.ref.keyFp,
          seconds: actualSeconds - estimate,
        }),
      ).catch(rethrow);
    }
  }

  return { bytes: audio.bytes, mime: audio.mime, aiLabel: true, headers: audio.headers, durationMs, segmentCount: audio.segmentCount, gapAfterMs: audio.gapAfterMs };
}
