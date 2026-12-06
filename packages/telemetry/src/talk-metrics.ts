/**
 * Strictly metadata-only schema and validator for MongoDB `talk_metrics` telemetry (Wave 13C).
 *
 * Invariant 7: zero subject content, transcripts, prompts, audio, raw IPs, emails, or arbitrary
 * strings may ever enter MongoDB telemetry. Every field is a UUID/hex hash, closed enum, bounded
 * non-negative number (or `null`), or `Date`, enforced via `z.strictObject`.
 */
import { z } from "zod";

/** 90-day TTL retention for voice-loop telemetry documents. */
export const TALK_METRICS_TTL_SECONDS = 90 * 24 * 60 * 60;

/** Upper bound on any single latency measurement (10 minutes in ms). */
export const TALK_METRICS_MAX_MS = 600_000;

/** Upper bound on any per-session counter. */
export const TALK_METRICS_MAX_COUNT = 100_000;

/** Matches either a canonical UUID or a 12..64-character lowercase/uppercase hex digest. */
export const UUID_OR_HASH_PATTERN =
  "^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[0-9a-fA-F]{12,64})$";

const UUID_OR_HASH_RE = new RegExp(UUID_OR_HASH_PATTERN);

const UuidOrHashSchema = z.string().regex(UUID_OR_HASH_RE, "must be a UUID or 12..64 hex hash");
const BoundedCountSchema = z.number().int().min(0).max(TALK_METRICS_MAX_COUNT);
const BoundedMsSchema = z.number().finite().min(0).max(TALK_METRICS_MAX_MS);
const BoundedMsNullableSchema = BoundedMsSchema.nullable();

export const TalkLocaleSchema = z.enum(["en", "vi"]);
export const TalkTransportSchema = z.enum(["pcm_stream", "blob_fallback", "ws_live", "mixed", "none"]);

export const TalkTransportCountsSchema = z.strictObject({
  pcmStream: BoundedCountSchema,
  blobFallback: BoundedCountSchema,
  wsLive: BoundedCountSchema,
});

const talkMetricsFields = {
  sessionId: UuidOrHashSchema,
  turnId: UuidOrHashSchema.optional(),
  workspaceId: UuidOrHashSchema.optional(),
  subjectId: UuidOrHashSchema.optional(),
  locale: TalkLocaleSchema.optional(),
  transport: TalkTransportSchema.optional(),
  turnCount: BoundedCountSchema,
  ttfaMs: BoundedMsNullableSchema.optional(),
  ttfaP95Ms: BoundedMsNullableSchema.optional(),
  ttfaMaxMs: BoundedMsNullableSchema.optional(),
  sttCommitMs: BoundedMsNullableSchema.optional(),
  sttCommitP95Ms: BoundedMsNullableSchema.optional(),
  firstLineMs: BoundedMsNullableSchema.optional(),
  firstLineP95Ms: BoundedMsNullableSchema.optional(),
  firstAudioMs: BoundedMsNullableSchema.optional(),
  firstAudioP95Ms: BoundedMsNullableSchema.optional(),
  bargeInCutMs: BoundedMsNullableSchema.optional(),
  bargeInCutP95Ms: BoundedMsNullableSchema.optional(),
  decisiveBargeIns: BoundedCountSchema.optional(),
  falseCutOffs: BoundedCountSchema.optional(),
  falseBargeIns: BoundedCountSchema.optional(),
  backchannelHolds: BoundedCountSchema.optional(),
  backchannelResumes: BoundedCountSchema.optional(),
  echoGraceSuppressed: BoundedCountSchema.optional(),
  ambientNoiseSuppressed: BoundedCountSchema.optional(),
  prefetchDispatched: BoundedCountSchema.optional(),
  prefetchHits: BoundedCountSchema.optional(),
  prefetchMisses: BoundedCountSchema.optional(),
  prefetchAborted: BoundedCountSchema.optional(),
  provenanceVerified: BoundedCountSchema.optional(),
  provenanceRejected: BoundedCountSchema.optional(),
  transportCounts: TalkTransportCountsSchema.optional(),
};

export const TalkMetricsInputSchema = z.strictObject({
  ...talkMetricsFields,
  createdAt: z.date().optional(),
});

export const TalkMetricsDocSchema = z.strictObject({
  ...talkMetricsFields,
  createdAt: z.date(),
});

export type TalkLocale = z.infer<typeof TalkLocaleSchema>;
export type TalkTransport = z.infer<typeof TalkTransportSchema>;
export type TalkMetricsInput = z.infer<typeof TalkMetricsInputSchema>;
export type TalkMetricsDoc = z.infer<typeof TalkMetricsDocSchema>;

/**
 * Validates and normalises a `talk_metrics` telemetry document.
 * Throws `ZodError` if any unknown, content, non-finite, or out-of-range field is present.
 */
export function parseTalkMetricsDoc(input: unknown): TalkMetricsDoc {
  const parsed = TalkMetricsInputSchema.parse(input);
  const createdAt = parsed.createdAt ?? new Date();
  if (Number.isNaN(createdAt.getTime())) {
    throw new Error("createdAt must be a valid Date");
  }
  return TalkMetricsDocSchema.parse({
    ...parsed,
    createdAt,
  });
}
