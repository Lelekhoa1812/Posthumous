/**
 * Strictly metadata-only schema and payload builder for `POST /api/v1/talk/[sessionId]/metrics`.
 *
 * Invariant 7: zero subject content, transcripts, prompts, audio or arbitrary strings may ever be
 * serialised or accepted. Every field is a bounded non-negative number (or `null` when a latency
 * distribution has zero samples) or belongs to a closed locale enum.
 */
import { z } from "zod";
import type { ConversationTelemetrySnapshot, TelemetryLocale } from "./conversation-metrics";

/** Upper bound on any single latency measurement (10 minutes in ms). */
export const MAX_METRIC_MS = 600_000;
/** Upper bound on any per-session counter. */
export const MAX_METRIC_COUNT = 100_000;

const BoundedCountSchema = z.number().int().min(0).max(MAX_METRIC_COUNT);
const BoundedMsSchema = z.number().finite().min(0).max(MAX_METRIC_MS);
const BoundedMsNullableSchema = BoundedMsSchema.nullable();

const LatencySummarySchema = z.strictObject({
  p50Ms: BoundedMsNullableSchema,
  p95Ms: BoundedMsNullableSchema,
  maxMs: BoundedMsNullableSchema,
});

export const TalkMetricsPayloadSchema = z.strictObject({
  turnCount: BoundedCountSchema,
  ttfaMs: LatencySummarySchema,
  sttCommitMs: LatencySummarySchema,
  firstLineSseMs: LatencySummarySchema,
  firstAudioMs: LatencySummarySchema,
  transports: z.strictObject({
    pcmStream: BoundedCountSchema,
    blobFallback: BoundedCountSchema,
    wsLive: BoundedCountSchema,
  }),
  prefetch: z.strictObject({
    dispatchedCount: BoundedCountSchema,
    hitCount: BoundedCountSchema,
    missCount: BoundedCountSchema,
    abortedCount: BoundedCountSchema,
  }),
  bargeIn: z.strictObject({
    decisiveCount: BoundedCountSchema,
    stopP50Ms: BoundedMsNullableSchema,
    stopP95Ms: BoundedMsNullableSchema,
    backchannelHoldCount: BoundedCountSchema,
    backchannelResumeCount: BoundedCountSchema,
    falseBargeInSuppressedCount: BoundedCountSchema,
    echoGraceSuppressedCount: BoundedCountSchema,
    ambientNoiseSuppressedCount: BoundedCountSchema,
  }),
  provenance: z.strictObject({
    verifiedCount: BoundedCountSchema,
    rejectedCount: BoundedCountSchema,
  }),
  locale: z.enum(["en", "vi"]).optional(),
});

export type TalkMetricsPayload = z.infer<typeof TalkMetricsPayloadSchema>;

function clampCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(MAX_METRIC_COUNT, Math.trunc(value));
}

function clampMsNullable(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  return Math.min(MAX_METRIC_MS, Math.round(value * 1000) / 1000);
}

/** True when the session has recorded at least one turn or voice-loop event worth flushing. */
export function hasFlushableMetrics(snapshot: ConversationTelemetrySnapshot): boolean {
  return (
    snapshot.turnCount > 0 ||
    snapshot.prefetch.dispatchedCount > 0 ||
    snapshot.prefetch.hitCount > 0 ||
    snapshot.prefetch.missCount > 0 ||
    snapshot.prefetch.abortedCount > 0 ||
    snapshot.bargeIn.decisiveCount > 0 ||
    snapshot.bargeIn.backchannelHoldCount > 0 ||
    snapshot.bargeIn.backchannelResumeCount > 0 ||
    snapshot.bargeIn.falseBargeInSuppressedCount > 0 ||
    snapshot.bargeIn.echoGraceSuppressedCount > 0 ||
    snapshot.bargeIn.ambientNoiseSuppressedCount > 0 ||
    snapshot.provenance.verifiedCount > 0 ||
    snapshot.provenance.rejectedCount > 0
  );
}

/** Projects a `ConversationTelemetrySnapshot` into the strict metadata-only wire payload. */
export function buildTalkMetricsPayload(
  snapshot: ConversationTelemetrySnapshot,
  locale?: TelemetryLocale,
): TalkMetricsPayload {
  const payload: TalkMetricsPayload = {
    turnCount: clampCount(snapshot.turnCount),
    ttfaMs: {
      p50Ms: clampMsNullable(snapshot.ttfa.endToEnd.p50Ms),
      p95Ms: clampMsNullable(snapshot.ttfa.endToEnd.p95Ms),
      maxMs: clampMsNullable(snapshot.ttfa.endToEnd.maxMs),
    },
    sttCommitMs: {
      p50Ms: clampMsNullable(snapshot.ttfa.speechEndToSttCommit.p50Ms),
      p95Ms: clampMsNullable(snapshot.ttfa.speechEndToSttCommit.p95Ms),
      maxMs: clampMsNullable(snapshot.ttfa.speechEndToSttCommit.maxMs),
    },
    firstLineSseMs: {
      p50Ms: clampMsNullable(snapshot.ttfa.sttCommitToFirstLineSse.p50Ms),
      p95Ms: clampMsNullable(snapshot.ttfa.sttCommitToFirstLineSse.p95Ms),
      maxMs: clampMsNullable(snapshot.ttfa.sttCommitToFirstLineSse.maxMs),
    },
    firstAudioMs: {
      p50Ms: clampMsNullable(snapshot.ttfa.firstLineSseToFirstAudio.p50Ms),
      p95Ms: clampMsNullable(snapshot.ttfa.firstLineSseToFirstAudio.p95Ms),
      maxMs: clampMsNullable(snapshot.ttfa.firstLineSseToFirstAudio.maxMs),
    },
    transports: {
      pcmStream: clampCount(snapshot.transport.pcm_stream),
      blobFallback: clampCount(snapshot.transport.blob_fallback),
      wsLive: clampCount(snapshot.transport.ws_live),
    },
    prefetch: {
      dispatchedCount: clampCount(snapshot.prefetch.dispatchedCount),
      hitCount: clampCount(snapshot.prefetch.hitCount),
      missCount: clampCount(snapshot.prefetch.missCount),
      abortedCount: clampCount(snapshot.prefetch.abortedCount),
    },
    bargeIn: {
      decisiveCount: clampCount(snapshot.bargeIn.decisiveCount),
      stopP50Ms: clampMsNullable(snapshot.bargeIn.stopLatency.p50Ms),
      stopP95Ms: clampMsNullable(snapshot.bargeIn.stopLatency.p95Ms),
      backchannelHoldCount: clampCount(snapshot.bargeIn.backchannelHoldCount),
      backchannelResumeCount: clampCount(snapshot.bargeIn.backchannelResumeCount),
      falseBargeInSuppressedCount: clampCount(snapshot.bargeIn.falseBargeInSuppressedCount),
      echoGraceSuppressedCount: clampCount(snapshot.bargeIn.echoGraceSuppressedCount),
      ambientNoiseSuppressedCount: clampCount(snapshot.bargeIn.ambientNoiseSuppressedCount),
    },
    provenance: {
      verifiedCount: clampCount(snapshot.provenance.verifiedCount),
      rejectedCount: clampCount(snapshot.provenance.rejectedCount),
    },
  };
  if (locale === "en" || locale === "vi") {
    payload.locale = locale;
  }
  return payload;
}
