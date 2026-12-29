import { thinkingCue } from "@posthumous/answer";
import {
  TalkCueRequestSchema,
  TalkLineAudioRequestSchema,
  TalkOriginalClipRequestSchema,
  UuidSchema,
  loadLimits,
} from "@posthumous/contracts";
import { sql, withActor, type Tx } from "@posthumous/db";
import { readObjectBytes } from "@posthumous/storage";
import { encodeWav, normaliseLoudness, parseWav, speechSegments, splitSpeechChunks, spokenText } from "@posthumous/voice";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { mapPgError } from "./pg-errors";
import { audioBlocked, restrictedAudioRanges } from "./restricted-audio";
import { getTalkGate, loadSession } from "./talk";
import { activeFishVoice } from "./talk-voice-access";
import { matchSpeech, parseStoredSpeech } from "./talk-view";
import { MAX_CUT_BYTES, speakMemorialSpoken, streamMemorialSpokenPcm } from "./voice";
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

  const turn = await withActor(actor, async (tx) => {
    // A restriction bumps the subject epoch: an answer written before it must not be voiced again.
    const pinned = await tx.selectFrom("sessions").select(["policy_epoch"]).where("id", "=", session.id).executeTakeFirst();
    const subject = await tx.selectFrom("subjects").select(["policy_epoch"]).where("id", "=", session.subject_id).executeTakeFirst();
    if (!pinned || !subject || Number(subject.policy_epoch) !== Number(pinned.policy_epoch)) {
      throw new ServiceError("forbidden", "access_revoked");
    }
    return tx
      .selectFrom("turns")
      .select(["state", "output_envelope", "speech"])
      .where("id", "=", request.turnId)
      .where("session_id", "=", session.id)
      .executeTakeFirst();
  }).catch(rethrow);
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
 * The listener's pace choice as a Fish speed multiplier. A closed list, so the request can never name an arbitrary
 * number; normal and absent are the default voice and leave every existing cached clip valid.
 */
export const PACE_SPEED = { slow: 0.85, normal: 1, fast: 1.15 } as const;

function paceSpeed(pace: "slow" | "normal" | "fast" | undefined): { speed?: number } {
  return pace === undefined || pace === "normal" ? {} : { speed: PACE_SPEED[pace] };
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
    ...paceSpeed(request.pace),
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
    ...(voice.calibratedGainDb !== undefined ? { calibratedGainDb: voice.calibratedGainDb } : {}),
    spoken,
    language,
    ...(request.segment === undefined ? {} : { segment: request.segment }),
    ...(opts?.signal ? { signal: opts.signal } : {}),
    ...paceSpeed(request.pace),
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

export type TalkOriginalClipAudio = {
  bytes: Uint8Array;
  contentType: string;
  disclosure: "ORIGINAL_RECORDING";
};

type CommittedOriginalClipEnvelope = {
  turnId: string;
  outcome: string;
  originalClip: {
    assetId: string;
    segmentId: string;
    startMs?: number;
    endMs?: number;
  } | null;
};

function parseCommittedOriginalClip(raw: unknown): CommittedOriginalClipEnvelope | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const nested =
    record.envelope && typeof record.envelope === "object" && !Array.isArray(record.envelope)
      ? (record.envelope as Record<string, unknown>)
      : null;
  const envelope = nested && typeof nested.turnId === "string" ? nested : typeof record.turnId === "string" ? record : null;
  if (!envelope || typeof envelope.turnId !== "string" || typeof envelope.outcome !== "string") return null;
  const rawClip = envelope.originalClip;
  if (!rawClip || typeof rawClip !== "object" || Array.isArray(rawClip)) {
    return { turnId: envelope.turnId, outcome: envelope.outcome, originalClip: null };
  }
  const clip = rawClip as Record<string, unknown>;
  if (typeof clip.assetId !== "string" || typeof clip.segmentId !== "string") {
    return { turnId: envelope.turnId, outcome: envelope.outcome, originalClip: null };
  }
  if (!UuidSchema.safeParse(clip.assetId).success || !UuidSchema.safeParse(clip.segmentId).success) {
    return { turnId: envelope.turnId, outcome: envelope.outcome, originalClip: null };
  }
  const startMs = typeof clip.startMs === "number" && Number.isFinite(clip.startMs) && clip.startMs >= 0 ? clip.startMs : undefined;
  const endMs = typeof clip.endMs === "number" && Number.isFinite(clip.endMs) && clip.endMs > 0 ? clip.endMs : undefined;
  return {
    turnId: envelope.turnId,
    outcome: envelope.outcome,
    originalClip: {
      assetId: clip.assetId,
      segmentId: clip.segmentId,
      ...(startMs !== undefined ? { startMs } : {}),
      ...(endMs !== undefined ? { endMs } : {}),
    },
  };
}

const SAFE_ORIGINAL_AUDIO_MIMES: Record<string, string> = {
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
  "audio/mp4": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/ogg": "audio/ogg",
  "audio/webm": "audio/webm",
  "audio/flac": "audio/flac",
};

function safeOriginalAudioMime(mime: string | null | undefined, kind: string): string | null {
  const base = typeof mime === "string" ? mime.split(";")[0]?.trim().toLowerCase() ?? "" : "";
  if (base && SAFE_ORIGINAL_AUDIO_MIMES[base]) return SAFE_ORIGINAL_AUDIO_MIMES[base]!;
  if (kind === "AUDIO") return "audio/wav";
  return null;
}

function looksLikeRiffWave(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  );
}

/**
 * Reads the authorised original archive recording for an `ORIGINAL_PLAYBACK` committed turn (ADR 0007 Rule 1).
 *
 * Verifies session, actor, active snapshot, `policy_epoch`, talk gate, committed `ORIGINAL_PLAYBACK` envelope, and
 * viewer-visible approved segment/asset/blob inside a short `withActor` RLS transaction. Loads audio bytes from
 * object storage strictly outside the transaction. For WAV recordings, trims to `[startMs, endMs]` when present and
 * loudness-normalises to -16 LUFS / -1 dBTP using plain RIFF/WAVE encoding with ZERO AI provenance tags or headers.
 */
export async function readTalkOriginalClip(
  actor: ServiceActor,
  input: unknown,
): Promise<TalkOriginalClipAudio> {
  const request = TalkOriginalClipRequestSchema.parse(input);
  const auth = await withActor(actor, async (tx) => {
    const session = await tx
      .selectFrom("sessions")
      .select(["id", "subject_id", "snapshot_id", "workspace_id", "state", "expires_at", "policy_epoch"])
      .where("id", "=", request.sessionId)
      .where("viewer_id", "=", actor.accountId)
      .executeTakeFirst();
    if (!session?.snapshot_id) throw new ServiceError("not_found", "session_not_found");
    if (session.state !== "ACTIVE" || new Date(session.expires_at).getTime() <= Date.now()) {
      throw new ServiceError("forbidden", "session_unavailable");
    }

    const subject = await tx
      .selectFrom("subjects")
      .select(["active_snapshot_id", "policy_epoch"])
      .where("id", "=", session.subject_id)
      .executeTakeFirst();
    if (!subject) throw new ServiceError("not_found", "subject_not_found");
    if (subject.active_snapshot_id !== session.snapshot_id || Number(subject.policy_epoch) !== Number(session.policy_epoch)) {
      throw new ServiceError("forbidden", "access_revoked");
    }

    const turn = await tx
      .selectFrom("turns")
      .select(["id", "state", "output_envelope", "policy_epoch"])
      .where("id", "=", request.turnId)
      .where("session_id", "=", session.id)
      .executeTakeFirst();
    if (!turn || turn.state !== "COMMITTED") throw new ServiceError("not_found", "turn_unknown");
    if (turn.policy_epoch != null && Number(turn.policy_epoch) !== Number(session.policy_epoch)) {
      throw new ServiceError("forbidden", "access_revoked");
    }

    const committed = parseCommittedOriginalClip(turn.output_envelope);
    if (!committed || committed.turnId !== request.turnId) throw new ServiceError("not_found", "turn_unknown");
    if (committed.outcome !== "ORIGINAL_PLAYBACK" || !committed.originalClip) {
      throw new ServiceError("not_found", "original_clip_unavailable");
    }
    const clip = committed.originalClip;

    // Under `withActor` RLS, `segments` and `assets` hide unapproved or wrong-audience material from viewers.
    const segment = await tx
      .selectFrom("segments")
      .select(["id", "asset_id"])
      .where("id", "=", clip.segmentId)
      .where("asset_id", "=", clip.assetId)
      .executeTakeFirst();
    if (!segment) throw new ServiceError("not_found", "original_clip_unavailable");

    const asset = await tx
      .selectFrom("assets")
      .select(["id", "workspace_id", "kind", "state", "original_blob_id"])
      .where("id", "=", clip.assetId)
      .where("subject_id", "=", session.subject_id)
      .where("state", "=", "APPROVED")
      .executeTakeFirst();
    if (!asset?.original_blob_id) throw new ServiceError("not_found", "original_clip_unavailable");

    const blob = await tx
      .selectFrom("blobs")
      .select(["id", "object_key", "mime", "sniffed_mime", "state"])
      .where("id", "=", asset.original_blob_id)
      .where("workspace_id", "=", asset.workspace_id)
      .executeTakeFirst();
    if (!blob?.object_key || blob.state === "PURGED") throw new ServiceError("not_found", "original_clip_unavailable");

    const contentType = safeOriginalAudioMime(blob.sniffed_mime ?? blob.mime, asset.kind);
    if (!contentType) throw new ServiceError("not_found", "original_clip_unavailable");

    const restricted = await restrictedAudioRanges(tx, asset.workspace_id, session.subject_id, asset.id);
    if (audioBlocked(restricted, clip.startMs, clip.endMs)) throw new ServiceError("not_found", "original_clip_unavailable");

    return {
      restricted: restricted.length > 0,
      subjectId: session.subject_id,
      objectKey: blob.object_key,
      contentType,
      startMs: clip.startMs,
      endMs: clip.endMs,
    };
  }).catch(rethrow);

  const gate = await getTalkGate(actor, { subjectId: auth.subjectId });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");

  // Storage read happens strictly outside any database transaction.
  const rawBytes = await readObjectBytes({ key: auth.objectKey, maxBytes: MAX_CUT_BYTES });

  if (auth.contentType === "audio/wav" || looksLikeRiffWave(rawBytes)) {
    const parsed = parseWav(rawBytes, { minMs: 100, maxMs: 600_000, minRate: 8_000, maxChannels: 2 });
    if (parsed.ok) {
      const { samples, sampleRate } = parsed.wav;
      let slice = samples;
      if (auth.startMs !== undefined && auth.endMs !== undefined && auth.endMs > auth.startMs) {
        const startSample = Math.max(0, Math.min(samples.length, Math.floor((auth.startMs / 1000) * sampleRate)));
        const endSample = Math.max(startSample, Math.min(samples.length, Math.ceil((auth.endMs / 1000) * sampleRate)));
        if (endSample > startSample) {
          slice = samples.subarray(startSample, endSample);
        }
      }
      // Times outside the file leave it untrimmed: never serve that when parts of it are restricted.
      if (auth.restricted && slice === samples) throw new ServiceError("not_found", "original_clip_unavailable");
      const normalised = normaliseLoudness(slice, sampleRate);
      // Plain RIFF/WAVE without LIST/INFO AI tags (ADR 0007 Rule 1: original recording, never AI-labelled).
      return {
        bytes: encodeWav(normalised.samples, sampleRate),
        contentType: "audio/wav",
        disclosure: "ORIGINAL_RECORDING",
      };
    }
  }

  // The recording could not be trimmed, so the whole file would play, restricted words and all.
  if (auth.restricted) throw new ServiceError("not_found", "original_clip_unavailable");
  return {
    bytes: rawBytes,
    contentType: auth.contentType,
    disclosure: "ORIGINAL_RECORDING",
  };
}
