import { hkdfSync, randomUUID } from "node:crypto";
import {
  AddVoiceSampleRequestSchema,
  ConfirmVoiceTermsRequestSchema,
  CreateVoiceReplicaRequestSchema,
  POSTHUMOUS_TERMS_VERSION,
  AcceptVoiceCutRequestSchema,
  PreviewEndedRequestSchema,
  PreviewVoiceRequestSchema,
  RecordHeirAttestationRequestSchema,
  ReplicaRefRequestSchema,
  RevokeHeirAttestationRequestSchema,
  SampleRefRequestSchema,
  SetSubjectSpeakerRequestSchema,
  SubjectVoiceRequestSchema,
  TONE_PREVIEW_IDS,
  VOICE_TERMS_VERSION,
  VoiceOverviewSchema,
  VoiceQualitySchema,
  VoiceReplicaSchema,
  VoiceSampleSchema,
  activationGaps,
  type AddVoiceSampleRequest,
  type ConfirmVoiceTermsRequest,
  type CreateVoiceReplicaRequest,
  type HeirAttestationDto,
  type AcceptVoiceCutRequest,
  type PreviewEndedRequest,
  type PreviewVoiceRequest,
  type RecordHeirAttestationRequest,
  type ReplicaRefRequest,
  type ReplicaState,
  type RevokeHeirAttestationRequest,
  type SampleRefRequest,
  type SetSubjectSpeakerRequest,
  type SubjectVoiceRequest,
  type TonePreviewId,
  type VoiceOverview,
  type VoicePreviewId,
  type VoiceQuality,
  type VoiceReplicaDto,
  type VoiceSampleDto,
} from "@posthumous/contracts";
import { redisKeyNamespace } from "@posthumous/store-scope";
import { decide, isTransitionOk, transition, type TransitionContext } from "@posthumous/core";
import { sql, withActor, withJob, type Tx } from "@posthumous/db";
import {
  deleteObjectWithReceipt,
  putObjectBytes,
  readObjectBytes,
  sha256Hex,
  voiceCutObjectKey,
  voiceSampleObjectKey,
  voiceSpeechCacheObjectKey,
  voiceSpeechCachePrefix,
  listObjects,
} from "@posthumous/storage";
import {
  AI_DISCLOSURE,
  CLAUSE_GAP_MS,
  FISH_PCM_DEFAULT_SAMPLE_RATE,
  heldOutMinMsFor,
  minCloneSpeechMsFor,
  MIN_CLONE_SPEECH_MS,
  MIN_SAMPLE_SPEECH_MS,
  PHONE_MIN_SAMPLE_RATE,
  liveKeyStateStore,
  SENTENCE_GAP_MS,
  STREAM_INITIAL_MAX_GAIN_DB,
  STREAM_INITIAL_MIN_GAIN_DB,
  StreamingLoudnessNormaliser,
  TARGET_LUFS,
  VI_TONE_CARRIER_PROBES,
  VoiceError,
  aiProvenanceHeaders,
  analyseSpeech,
  assertMemorialFishModel,
  cloneRoundTripThresholds,
  createCloner,
  createSynthesiser,
  createTranscriber,
  encodeWav,
  finaliseStreamedWav,
  fishPaidAllowed,
  isMemorialSlot,
  keysFor,
  memorialFishModels,
  chooseFishModel,
  evaluateClone,
  formatVoiceRef,
  medianMs,
  resolveFishModel,
  isBandLimitedSampleRate,
  isVoiceError,
  judgeSample,
  measureLoudness,
  memorialFishPlayback,
  normaliseLoudness,
  parseVoiceRef,
  parseWav,
  readWavInfoTags,
  renderPlaybackWav,
  referenceClean,
  replicaLabelPrefix,
  selectCleanCut,
  type CleanCut,
  cutRefusal,
  needsSubjectChoice,
  speechCacheDigest,
  spokenText,
  speechSegments,
  splitSpeechChunks,
  spokenProbeLanguages,
  synthesiseSpokenPcmLive,
  tagSynthesisedAudio,
  trainingReferenceWavs,
  voiceSettings,
  wavStreamHeaderWithAiProvenance,
  wavWithAiProvenance,
  type CutCandidate,
  type FetchLike,
  type FishMemorialModel,
  type FishModelCandidate,
  type FishSample,
  type FishTtsPcmStreamResult,
  type FishWebSocketCtor,
  type KeyStateStore,
  type SampleMetrics,
  type SpeakerSpan,
  type SpeakerVerifier,
  type SpeechBoundary,
  type Synthesiser,
  type UsageEvent,
  type UsageSink,
  type VoiceDeps,
  type VoiceRef,
} from "@posthumous/voice";
import { buildAbacBundle, requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import { hashRequest } from "./hash";
import { beginIdempotent, completeIdempotent } from "./idempotency";
import { mapPgError } from "./pg-errors";
import { assertStepUpFresh } from "./step-up";
import { activateTermsConsent, activeTermsVersion } from "./terms";
import type { ServiceActor, ServiceOpts } from "./types";
import { guardedByteCache, objectByteCache, readThroughByteCache, type ByteCache } from "./voice-cache";
import { HEIR_ROLE_SEATS, decideHeirRevoke, listCurrentHeirAttestations, requireCurrentHeirAttestation } from "./voice-heir";
import { ensureSpeakerVerifier, loadedSpeakerVerifier } from "./voice-speaker";
import { PLAYBACK_TOKEN_TTL_MS, checkCutToken, checkPlaybackToken, signCutToken, signPlaybackToken } from "./voice-token";
import { readCalibratedGainDb } from "./talk-voice-access";

/** 60 s of 24 kHz mono 16-bit is about 2.9 MB; the cap stays under the 4.5 MB function body limit. */
export const MAX_SAMPLE_BYTES = 4_000_000;
/** Up to ~3 minutes of 48 kHz mono 16-bit PCM WAV (~17.3 MB) for the clean-cut listening proxy. */
export const MAX_CUT_BYTES = 20_000_000;
export const MAX_SAMPLE_MS = 90_000;
export { MIN_CLONE_SPEECH_MS, MIN_SAMPLE_SPEECH_MS };
export const RECOMMENDED_CLONE_SPEECH_MS = 90_000;
const CLONE_SPEECH_CAP_MS = 180_000;
const CLONE_MAX_FILES = 10;

const CALM_PREVIEW_IDS = ["greeting", "everyday", "warm", "question"] as const;
type CalmPreviewId = (typeof CALM_PREVIEW_IDS)[number];

const TONE_LINE: Record<TonePreviewId, string> = {
  tone_ngang: VI_TONE_CARRIER_PROBES[0] ?? "",
  tone_huyen: VI_TONE_CARRIER_PROBES[1] ?? "",
  tone_sac: VI_TONE_CARRIER_PROBES[2] ?? "",
  tone_hoi: VI_TONE_CARRIER_PROBES[3] ?? "",
  tone_nga: VI_TONE_CARRIER_PROBES[4] ?? "",
  tone_nang: VI_TONE_CARRIER_PROBES[5] ?? "",
};

const PREVIEW_TEXT: Record<"en" | "vi", Record<CalmPreviewId, string>> = {
  en: {
    greeting: "Hello. It's good to hear from you.",
    everyday: "This is a short preview, read at a natural, everyday pace.",
    warm: "Take your time. There is no rush.",
    question: "What would you like to talk about today?",
  },
  vi: {
    greeting: "Xin chào. Rất vui được trò chuyện cùng bạn.",
    everyday: "Đây là một đoạn nghe thử ngắn, đọc với nhịp độ tự nhiên hằng ngày.",
    warm: "Cứ từ từ thôi. Không có gì phải vội.",
    question: "Hôm nay bạn muốn nói chuyện về điều gì?",
  },
};

// ---------- runtime ----------

export type MemorialPcmStreamRequest = {
  ref: VoiceRef;
  text: string;
  language: "en" | "vi";
  model: string;
  sampleRate: number;
  signal?: AbortSignal;
};

export type MemorialPcmStreamer = (req: MemorialPcmStreamRequest) => Promise<FishTtsPcmStreamResult>;

type VoiceRuntime = {
  state?: KeyStateStore;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  /** Tests inject a named mock WebSocket constructor. Production rejects it (Invariant 8). */
  webSocketImpl?: FishWebSocketCtor;
  previewCache?: ByteCache;
  /** Production leaves this unset until a speaker model is constructed. */
  speaker?: SpeakerVerifier;
  playbackSecret?: string;
  /** Tests inject a named mock synthesiser. Production rejects it. */
  synthesiser?: Synthesiser;
  /** Tests inject a named mock PCM streamer. Production rejects it. */
  pcmStreamer?: MemorialPcmStreamer;
  /** Tests inject a named test double for the activation Fish probe. Production rejects it and probes Fish for real. */
  fishModelProbe?: FishModelProbeRunner;
};
let runtime: VoiceRuntime = {};
let sharedState: KeyStateStore | null = null;

const PLAYBACK_HKDF_SALT = "posthumous:voice-playback-token:v1";
const PLAYBACK_HKDF_INFO = "hmac-sha256:voice-preview-playback";

/** Tests inject a memory key-state store and a recorded fetch; production uses Redis and the real network. */
export function configureVoiceRuntimeForTests(next: VoiceRuntime): void {
  if (!process.env.VITEST || process.env.NODE_ENV === "production") {
    throw new Error("configureVoiceRuntimeForTests is only available under Vitest outside production");
  }
  runtime = next;
}

/** Rejects any injected test override in production (AGENTS.md Invariant 8). */
function assertNoTestOverridesInProduction(): void {
  if (process.env.NODE_ENV !== "production") return;
  if (
    runtime.state ||
    runtime.fetchImpl ||
    runtime.webSocketImpl ||
    runtime.previewCache ||
    runtime.speaker ||
    runtime.synthesiser ||
    runtime.pcmStreamer ||
    runtime.fishModelProbe ||
    runtime.playbackSecret ||
    runtime.env
  ) {
    throw new Error("mock adapters are rejected");
  }
}

function stateStore(): KeyStateStore {
  assertNoTestOverridesInProduction();
  if (runtime.state) return runtime.state;
  sharedState ??= liveKeyStateStore(redisKeyNamespace());
  return sharedState;
}

function usageSink(actor: ServiceActor, workspaceId: string): UsageSink {
  return {
    async record(e: UsageEvent) {
      await withActor(actor, (tx) =>
        tx
          .insertInto("speech_usage")
          .values({
            workspace_id: workspaceId,
            account_id: actor.accountId,
            provider: e.provider,
            key_fp: e.keyFp,
            feature: e.feature,
            units: String(e.units),
            unit_kind: e.unitKind,
            status: e.status,
            request_id: e.requestId ?? null,
          })
          .execute(),
      ).catch(() => undefined);
    },
  };
}

function voiceDeps(actor: ServiceActor, workspaceId: string): VoiceDeps {
  assertNoTestOverridesInProduction();
  return {
    state: stateStore(),
    usage: usageSink(actor, workspaceId),
    env: runtime.env,
    fetchImpl: runtime.fetchImpl,
    webSocketImpl: runtime.webSocketImpl,
    speaker: runtime.speaker ?? loadedSpeakerVerifier(),
  };
}

function deriveFallbackPlaybackKey(cookieSecret: string): string {
  return Buffer.from(hkdfSync("sha256", cookieSecret, PLAYBACK_HKDF_SALT, PLAYBACK_HKDF_INFO, 32)).toString("base64url");
}

function playbackSecret(): string | null {
  assertNoTestOverridesInProduction();
  const dedicated =
    runtime.playbackSecret ??
    runtime.env?.VOICE_PLAYBACK_TOKEN_SECRET ??
    process.env.VOICE_PLAYBACK_TOKEN_SECRET;
  if (dedicated) return dedicated;
  const fallback = runtime.env?.NEON_AUTH_COOKIE_SECRET ?? process.env.NEON_AUTH_COOKIE_SECRET;
  return fallback ? deriveFallbackPlaybackKey(fallback) : null;
}

/** Scheduled jobs record speech usage against the workspace with no account. */
export function jobVoiceDeps(workspaceId: string): VoiceDeps {
  assertNoTestOverridesInProduction();
  const usage: UsageSink = {
    async record(e: UsageEvent) {
      await withJob({ workspaceId }, (tx) =>
        tx
          .insertInto("speech_usage")
          .values({
            workspace_id: workspaceId,
            account_id: null,
            provider: e.provider,
            key_fp: e.keyFp,
            feature: e.feature,
            units: String(e.units),
            unit_kind: e.unitKind,
            status: e.status,
            request_id: e.requestId ?? null,
          })
          .execute(),
      ).catch(() => undefined);
    },
  };
  return { state: stateStore(), usage, env: runtime.env, fetchImpl: runtime.fetchImpl };
}

// ---------- mapping ----------

type ReplicaRow = {
  id: string;
  subject_id: string;
  state: string;
  display_name: string | null;
  language: string | null;
  provider_id: string;
  failure_code: string | null;
  quality: unknown;
  languages: string[];
  created_at: Date | string;
  updated_at: Date | string;
};

type SampleRow = {
  id: string;
  status: string;
  metrics: unknown;
  source: string;
  duration_ms: number;
  transcript_language: string | null;
  subject_speaker: string | null;
  created_at: Date | string;
};

const iso = (d: Date | string) => new Date(d).toISOString();

function toReplicaDto(r: ReplicaRow): VoiceReplicaDto {
  const quality = VoiceQualitySchema.safeParse(r.quality);
  return VoiceReplicaSchema.parse({
    id: r.id,
    subjectId: r.subject_id,
    state: r.state,
    displayName: r.display_name,
    language: r.language,
    provider: r.provider_id,
    failureCode: r.failure_code,
    quality: quality.success ? quality.data : null,
    languages: r.languages ?? [],
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  });
}

function storedBandLimited(metrics: unknown): boolean {
  const stored = metrics as { metrics?: SampleMetrics; reasons?: string[]; bandLimited?: boolean } | null;
  if (stored?.bandLimited === true) return true;
  if (stored?.reasons?.includes("band_limited")) return true;
  const rate = stored?.metrics?.sampleRate;
  return typeof rate === "number" && isBandLimitedSampleRate(rate);
}

/** Per diarized voice: total speech and the first moment it speaks. Ordered by first appearance. */
function sampleSpeakers(metrics: unknown): { label: string; speechMs: number; firstStartMs: number }[] {
  const byLabel = new Map<string, { label: string; speechMs: number; firstStartMs: number }>();
  for (const span of readSpeakers(metrics) ?? []) {
    const ms = Math.max(0, Math.round(span.endMs - span.startMs));
    const start = Math.max(0, Math.round(span.startMs));
    const existing = byLabel.get(span.speaker);
    if (existing) {
      existing.speechMs += ms;
      existing.firstStartMs = Math.min(existing.firstStartMs, start);
    } else {
      byLabel.set(span.speaker, { label: span.speaker, speechMs: ms, firstStartMs: start });
    }
  }
  return [...byLabel.values()].sort((a, b) => a.firstStartMs - b.firstStartMs);
}

function toSampleDto(r: SampleRow): VoiceSampleDto {
  const m = r.metrics as { metrics?: SampleMetrics; verdict?: "accept" | "warn" | "reject"; reasons?: string[] } | null;
  return VoiceSampleSchema.parse({
    id: r.id,
    status: r.status,
    verdict: m?.verdict ?? "accept",
    reasons: m?.reasons ?? [],
    metrics: m?.metrics ?? null,
    source: r.source,
    durationMs: r.duration_ms,
    transcriptLanguage: r.transcript_language,
    createdAt: iso(r.created_at),
    bandLimited: storedBandLimited(r.metrics),
    speakers: sampleSpeakers(r.metrics),
    subjectSpeaker: r.subject_speaker ?? null,
    needsSubjectChoice: needsSubjectChoice(readSpeakers(r.metrics)),
  });
}

/** Fixed preview lines. The probe script must keep the same English strings. Tone lines exist only in Vietnamese. */
export function voicePreviewText(language: "en" | "vi", previewId: VoicePreviewId): string {
  if ((TONE_PREVIEW_IDS as readonly string[]).includes(previewId)) {
    if (language !== "vi") throw new ServiceError("invalid", "invalid_line");
    return TONE_LINE[previewId as TonePreviewId];
  }
  return PREVIEW_TEXT[language][previewId as CalmPreviewId];
}

const REPLICA_COLUMNS = [
  "id",
  "subject_id",
  "workspace_id",
  "state",
  "display_name",
  "language",
  "provider_id",
  "failure_code",
  "quality",
  "languages",
  "opaque_provider_ref",
  "consent_version",
  "fish_model",
  "created_at",
  "updated_at",
] as const;

async function loadReplica(tx: Tx, replicaId: string, lock = false) {
  let q = tx.selectFrom("replicas").select(REPLICA_COLUMNS).where("id", "=", replicaId).where("modality", "=", "VOICE");
  if (lock) q = q.forUpdate();
  const row = await q.executeTakeFirst();
  if (!row) throw new ServiceError("not_found", "replica_not_found");
  return row;
}

/** Applies one replica event through the core machine; the database guard checks the same table. */
export async function moveReplica(
  tx: Tx,
  replicaId: string,
  from: ReplicaState,
  event: Parameters<typeof transition>[2],
  ctx: TransitionContext,
  patch: Record<string, unknown> = {},
) {
  const next = transition("replica", from, event, ctx);
  if (!isTransitionOk(next)) throw new ServiceError("conflict", next.reason);
  const updated = await tx
    .updateTable("replicas")
    .set({ ...patch, state: next.to })
    .where("id", "=", replicaId)
    .where("state", "=", from)
    .returning(REPLICA_COLUMNS)
    .executeTakeFirst();
  if (!updated) throw new ServiceError("conflict", "replica_state_changed");
  return updated;
}

function abacAudit(actor: ServiceActor, action: string, targetType: string, targetId: string) {
  return {
    action,
    targetType,
    targetId,
    traceId: actor.traceId,
    ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
  };
}

async function resolveSubjectWorkspace(tx: Tx, subjectId: string): Promise<string | null> {
  const row = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirst();
  return row?.workspace_id ?? null;
}

async function resolveReplicaWorkspace(tx: Tx, replicaId: string): Promise<string | null> {
  const row = await tx
    .selectFrom("replicas")
    .select("workspace_id")
    .where("id", "=", replicaId)
    .where("modality", "=", "VOICE")
    .executeTakeFirst();
  return row?.workspace_id ?? null;
}

async function resolveSampleWorkspace(tx: Tx, sampleId: string): Promise<string | null> {
  const row = await tx.selectFrom("voice_samples").select("workspace_id").where("id", "=", sampleId).executeTakeFirst();
  return row?.workspace_id ?? null;
}

// ---------- reads ----------

export async function getVoiceOverview(actor: ServiceActor, input: SubjectVoiceRequest): Promise<VoiceOverview> {
  const validated = SubjectVoiceRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const bundle = await buildAbacBundle(tx, actor.accountId, validated.subjectId);
    if (!bundle) throw new ServiceError("not_found", "subject_not_found");
    const subject = await tx
      .selectFrom("subjects")
      .select(["lifecycle_state", "deceased_attested_at", "locale"])
      .where("id", "=", validated.subjectId)
      .executeTakeFirstOrThrow();
    const replicas = await tx
      .selectFrom("replicas")
      .select(REPLICA_COLUMNS)
      .where("subject_id", "=", validated.subjectId)
      .where("modality", "=", "VOICE")
      .where("state", "<>", "DELETED")
      .orderBy("created_at", "desc")
      .execute();
    const samples = await tx
      .selectFrom("voice_samples")
      .select(["id", "status", "metrics", "source", "duration_ms", "transcript_language", "subject_speaker", "created_at"])
      .where("subject_id", "=", validated.subjectId)
      .where("status", "=", "ACCEPTED")
      .orderBy("created_at", "asc")
      .execute();
    const acceptedSpeechMs = samples.reduce((sum, s) => {
      const m = (s.metrics as { metrics?: SampleMetrics } | null)?.metrics;
      return sum + Math.round(m?.activeSpeechMs ?? 0);
    }, 0);
    const voiceTerms = await activeTermsVersion(tx, validated.subjectId, "voice_replica");
    const posthumousTerms = await activeTermsVersion(tx, validated.subjectId, "posthumous_text");
    const canManage = decide(bundle.actor, "manage_consent", bundle.resource, bundle.context).allow;
    const heirAttestations = await listCurrentHeirAttestations(tx, validated.subjectId, actor.accountId);
    return VoiceOverviewSchema.parse({
      subjectId: validated.subjectId,
      subjectState: subject.lifecycle_state,
      deceasedAttested: subject.deceased_attested_at != null,
      voiceTermsAccepted: voiceTerms === VOICE_TERMS_VERSION,
      posthumousTermsAccepted: posthumousTerms === POSTHUMOUS_TERMS_VERSION,
      canManage,
      heirAttestations,
      replicas: replicas.map(toReplicaDto),
      samples: samples.map(toSampleDto),
      acceptedSpeechMs,
      // The amount depends on the languages the voice will speak: Vietnamese needs a longer held-out hold.
      minCloneSpeechMs: minCloneSpeechMsFor(spokenLanguagesFor("multi", subject.locale, samples.map((s) => s.transcript_language))),
      recommendedCloneSpeechMs: RECOMMENDED_CLONE_SPEECH_MS,
      minSampleSpeechMs: MIN_SAMPLE_SPEECH_MS,
      requestId,
    });
  });
}

// ---------- terms ----------

/** The short voice terms confirmation (ADR 0007), recorded as voice_replica consent. */
export async function confirmVoiceTerms(
  actor: ServiceActor,
  input: ConfirmVoiceTermsRequest,
  opts?: ServiceOpts,
): Promise<{ subjectId: string; version: number; requestId: string }> {
  return runMutation(actor, input, ConfirmVoiceTermsRequestSchema, opts, {
    route: "voice.terms",
    auditAction: "voice.terms_confirmed",
    targetType: "subject",
    targetId: input.subjectId,
  }, {
    resolveWorkspaceId: (tx, v) => resolveSubjectWorkspace(tx, v.subjectId),
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, input.subjectId, "manage_consent", abacAudit(actor, "voice.terms_confirmed", "subject", input.subjectId));
    },
    body: async (tx, requestId, validated) => {
      const subject = await tx
        .selectFrom("subjects")
        .select(["workspace_id", "deceased_attested_at"])
        .where("id", "=", validated.subjectId)
        .executeTakeFirstOrThrow();
      const version = await activateTermsConsent(tx, {
        workspaceId: subject.workspace_id,
        subjectId: validated.subjectId,
        purpose: "voice_replica",
        termsVersion: validated.termsVersion,
        actorAccountId: actor.accountId,
        basis: subject.deceased_attested_at != null ? "owner_for_deceased" : "subject",
      });
      return { subjectId: validated.subjectId, version, requestId, workspaceId: subject.workspace_id };
    },
  });
}

// ---------- heir attestation (ADR 0007 amendment, mission X2) ----------

/**
 * The keeper attests they are, or act for, the legal heir or estate, and names their relationship. Only the keeper
 * seats (owner, subject) may record it, and only for a deceased person. Recording bumps the policy epoch.
 */
export async function recordHeirAttestation(
  actor: ServiceActor,
  input: RecordHeirAttestationRequest,
  opts?: ServiceOpts,
): Promise<{ attestation: HeirAttestationDto; requestId: string }> {
  return runMutation(actor, input, RecordHeirAttestationRequestSchema, opts, {
    route: "voice.heir_attest",
    auditAction: "voice.heir_attested",
    targetType: "subject",
    targetId: input.subjectId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: (tx, v) => resolveSubjectWorkspace(tx, v.subjectId),
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, input.subjectId, "provision_replica", abacAudit(actor, "voice.heir_attested", "subject", input.subjectId));
    },
    body: async (tx, requestId, validated) => {
      const subject = await tx
        .selectFrom("subjects")
        .select(["workspace_id", "deceased_attested_at"])
        .where("id", "=", validated.subjectId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (subject.deceased_attested_at == null) throw new ServiceError("conflict", "subject_not_deceased");
      const existing = await tx
        .selectFrom("voice_heir_attestations")
        .select("id")
        .where("subject_id", "=", validated.subjectId)
        .where("attested_by", "=", actor.accountId)
        .where("revoked_at", "is", null)
        .executeTakeFirst();
      if (existing) throw new ServiceError("conflict", "heir_attestation_exists");
      const row = await tx
        .insertInto("voice_heir_attestations")
        .values({
          workspace_id: subject.workspace_id,
          subject_id: validated.subjectId,
          attested_by: actor.accountId,
          relationship: validated.relationship,
          statement_version: validated.statementVersion,
        })
        .returning(["id", "relationship", "statement_version", "attested_at"])
        .executeTakeFirstOrThrow();
      await sql`select app.bump_policy_epoch(${validated.subjectId}::uuid, ${"voice.heir_attested"})`.execute(tx);
      return {
        attestation: {
          id: row.id,
          relationship: row.relationship as HeirAttestationDto["relationship"],
          statementVersion: row.statement_version,
          attestedAt: new Date(row.attested_at).toISOString(),
          attestedByYou: true,
        },
        requestId,
        workspaceId: subject.workspace_id,
      };
    },
  });
}

/**
 * Another heir or the estate withdraws the voice. Every current attestation for the person ends, every ACTIVE voice is
 * suspended so it stops playing, and the policy epoch bumps in the same transaction. The caller must hold a keeper or
 * heir seat and must not be one of the people who attested (decideHeirRevoke). Withdrawn attestations are kept as evidence.
 */
export async function revokeHeirAttestation(
  actor: ServiceActor,
  input: RevokeHeirAttestationRequest,
  opts?: ServiceOpts,
): Promise<{ subjectId: string; withdrawnCount: number; suspendedReplicaIds: string[]; requestId: string }> {
  const result = await runMutation(actor, input, RevokeHeirAttestationRequestSchema, opts, {
    route: "voice.heir_revoke",
    auditAction: "voice.heir_revoked",
    targetType: "subject",
    targetId: input.subjectId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: (tx, v) => resolveSubjectWorkspace(tx, v.subjectId),
    body: async (tx, requestId, validated) => {
      const bundle = await buildAbacBundle(tx, actor.accountId, validated.subjectId);
      if (!bundle) throw new ServiceError("not_found", "subject_not_found");
      // Check keeper/heir role before acquiring FOR UPDATE on subjects (non-heirs like VIEWER cannot lock subjects under RLS).
      if (!bundle.actor.roles.some((role) => HEIR_ROLE_SEATS.includes(role))) {
        throw new ServiceError("forbidden", "role_insufficient");
      }
      const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", validated.subjectId).forUpdate().executeTakeFirstOrThrow();
      // Read via SELECT RLS (not FOR UPDATE) so the caller's own attestation stays visible to decideHeirRevoke
      // (app_revoke FOR UPDATE hides rows where attested_by = current_account_id(), which would mask 409 as 404).
      // The subjects FOR UPDATE lock above already serialises concurrent attestations and revocations for this subject.
      const current = await tx
        .selectFrom("voice_heir_attestations")
        .select(["id", "attested_by"])
        .where("subject_id", "=", validated.subjectId)
        .where("revoked_at", "is", null)
        .execute();
      const decision = decideHeirRevoke({
        accountId: actor.accountId,
        roles: bundle.actor.roles,
        current: current.map((row) => ({ attestedBy: row.attested_by })),
      });
      if (!decision.allow) throw new ServiceError(decision.code, decision.reason);

      await tx
        .updateTable("voice_heir_attestations")
        .set({ revoked_at: new Date(), revoked_by: actor.accountId, revoke_reason: validated.reason })
        .where("subject_id", "=", validated.subjectId)
        .where("revoked_at", "is", null)
        .execute();

      const active = await tx
        .selectFrom("replicas")
        .select(["id", "state"])
        .where("subject_id", "=", validated.subjectId)
        .where("modality", "=", "VOICE")
        .where("state", "=", "ACTIVE")
        .forUpdate()
        .execute();
      for (const replica of active) await moveReplica(tx, replica.id, "ACTIVE", "suspend", {});
      await sql`select app.bump_policy_epoch(${validated.subjectId}::uuid, ${"voice.heir_revoked"})`.execute(tx);
      return {
        subjectId: validated.subjectId,
        withdrawnCount: current.length,
        suspendedReplicaIds: active.map((replica) => replica.id),
        requestId,
        workspaceId: subject.workspace_id,
      };
    },
  });
  // A replayed response may carry no workspace id; resolve it again so a retry can still clear the clips.
  const workspaceId =
    (result as { workspaceId?: string }).workspaceId ?? (await withActor(actor, (tx) => resolveSubjectWorkspace(tx, result.subjectId)));
  // The voice is already unplayable, so a storage fault must not fail the withdrawal. Try again before giving up:
  // repeating the request replays it and clears what is left, and erasing the memorial removes the whole folder.
  if (workspaceId) {
    let cleared = false;
    for (let attempt = 0; attempt < 3 && !cleared; attempt += 1) {
      cleared = await purgeSpeechCache(workspaceId, result.subjectId).then(() => true, () => false);
    }
    if (!cleared) console.warn("voice cache purge failed after withdrawal");
  }
  return result;
}

/**
 * True after another heir or the estate withdrew the voice (revokeHeirAttestation) and nobody has attested since. A
 * voice suspended for any other reason can still be previewed; a withdrawn one cannot be played to anyone.
 */
async function assertVoiceNotWithdrawn(tx: Tx, subjectId: string): Promise<void> {
  const rows = await tx.selectFrom("voice_heir_attestations").select(["revoked_at"]).where("subject_id", "=", subjectId).execute();
  if (rows.length > 0 && rows.every((row) => row.revoked_at !== null)) throw new ServiceError("conflict", "voice_withdrawn");
}

/** Whether a clip of this voice may still be stored. */
async function voiceStillStands(actor: ServiceActor, subjectId: string, replicaId: string, states: readonly string[]): Promise<boolean> {
  return withActor(actor, async (tx) => {
    const row = await tx.selectFrom("replicas").select(["state"]).where("id", "=", replicaId).executeTakeFirst();
    if (!row || !states.includes(row.state)) return false;
    await assertVoiceNotWithdrawn(tx, subjectId);
    return true;
  });
}

/** Cached clips are copies of the voice, so they go when the voice is deleted or withdrawn. */
async function purgeSpeechCache(workspaceId: string, subjectId: string): Promise<void> {
  for (const object of await listObjects({ prefix: voiceSpeechCachePrefix(workspaceId, subjectId) })) {
    await deleteObjectWithReceipt({ key: object.key });
  }
}

// ---------- samples ----------

/**
 * Validates a WAV sample on the server (format, level, noise, speech share), transcribes it with Scribe and
 * stores it. A rejected sample is never stored; the verdict explains why.
 */
export async function addVoiceSample(
  actor: ServiceActor,
  input: AddVoiceSampleRequest,
  bytes: Uint8Array,
): Promise<VoiceSampleDto & { requestId: string }> {
  const validated = AddVoiceSampleRequestSchema.parse(input);
  if (bytes.byteLength === 0) throw new ServiceError("invalid", "sample_empty");
  if (bytes.byteLength > MAX_SAMPLE_BYTES) throw new ServiceError("invalid", "sample_too_large");

  const gate = await withActor(actor, async (tx) => {
    const { workspaceId } = await requireAbac(
      tx,
      actor.accountId,
      validated.subjectId,
      "provision_replica",
      abacAudit(actor, "voice.sample_add", "subject", validated.subjectId),
    );
    if ((await activeTermsVersion(tx, validated.subjectId, "voice_replica")) !== VOICE_TERMS_VERSION) {
      throw new ServiceError("conflict", "voice_terms_required");
    }
    return { workspaceId };
  }).catch(rethrowService);

  const parsed = parseWav(bytes, { minMs: 3000, maxMs: MAX_SAMPLE_MS, minRate: PHONE_MIN_SAMPLE_RATE, maxChannels: 2 });
  if (!parsed.ok) {
    return {
      ...VoiceSampleSchema.parse({
        id: null,
        status: "REJECTED",
        verdict: "reject",
        reasons: [`wav_${parsed.reason}`],
        metrics: null,
        source: validated.source,
        durationMs: 0,
        transcriptLanguage: null,
        createdAt: null,
        bandLimited: false,
        speakers: [],
        subjectSpeaker: null,
        needsSubjectChoice: false,
      }),
      requestId: randomUUID(),
    };
  }
  const metrics = analyseSpeech(parsed.wav);
  const verdict = judgeSample(metrics, "clone");
  if (verdict.verdict === "reject") {
    return {
      ...VoiceSampleSchema.parse({
        id: null,
        status: "REJECTED",
        verdict: "reject",
        reasons: verdict.reasons,
        metrics,
        source: validated.source,
        durationMs: Math.round(parsed.wav.durationMs),
        transcriptLanguage: null,
        createdAt: null,
        bandLimited: isBandLimitedSampleRate(parsed.wav.sampleRate),
        speakers: [],
        subjectSpeaker: null,
        needsSubjectChoice: false,
      }),
      requestId: randomUUID(),
    };
  }

  const sha = sha256Hex(bytes);
  const duplicate = await withActor(actor, (tx) =>
    tx
      .selectFrom("voice_samples")
      .select("id")
      .where("subject_id", "=", validated.subjectId)
      .where("sha256", "=", sha)
      .executeTakeFirst(),
  );
  if (duplicate) throw new ServiceError("conflict", "sample_duplicate");

  const deps = voiceDeps(actor, gate.workspaceId);
  let transcript: { text: string; language: string | null; speakers?: SpeakerSpan[] } | null = null;
  try {
    const t = await createTranscriber(deps).transcribe(
      { bytes, mime: "audio/wav", filename: "sample.wav", durationMs: Math.round(parsed.wav.durationMs) },
      {},
    );
    transcript = { text: t.text, language: t.language, speakers: speakerSpans(t.words) };
  } catch (e) {
    if (!isVoiceError(e, "exhausted", "not_configured", "rate_limited", "timeout", "provider_error")) throw mapVoiceError(e);
  }

  const sampleId = randomUUID();
  const objectKey = voiceSampleObjectKey(gate.workspaceId, validated.subjectId, sampleId);
  await putObjectBytes({ key: objectKey, bytes, contentType: "audio/wav" });

  return withActor(actor, async (tx) => {
    const row = await tx
      .insertInto("voice_samples")
      .values({
        id: sampleId,
        workspace_id: gate.workspaceId,
        subject_id: validated.subjectId,
        uploaded_by: actor.accountId,
        source: validated.source,
        object_key: objectKey,
        sha256: sha,
        bytes: String(bytes.byteLength),
        duration_ms: Math.max(1, Math.round(parsed.wav.durationMs)),
        sample_rate: parsed.wav.sampleRate,
        metrics: JSON.parse(
          JSON.stringify({
            metrics,
            verdict: verdict.verdict,
            reasons: verdict.reasons,
            bandLimited: isBandLimitedSampleRate(parsed.wav.sampleRate),
            ...(transcript?.speakers ? { speakers: transcript.speakers } : {}),
          }),
        ),
        status: "ACCEPTED",
        transcript: transcript?.text ?? null,
        transcript_language: transcript?.language ?? null,
      })
      .returning(["id", "status", "metrics", "source", "duration_ms", "transcript_language", "subject_speaker", "created_at"])
      .executeTakeFirstOrThrow();
    await sql`
      insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, trace_id)
      values (${gate.workspaceId}, ${actor.accountId}, ${"voice.sample_add"}, ${"voice_sample"}, ${row.id}, ${"OK"}, ${actor.traceId ?? null})
    `.execute(tx);
    return { ...toSampleDto(row), requestId: randomUUID() };
  }).catch(rethrowService);
}

/**
 * The keeper's choice of which diarized voice is the person. Null means "not sure", which keeps the sample out of the
 * clone until a voice is chosen. Changing it bumps the subject's policy epoch in the same transaction.
 */
export async function setSubjectSpeaker(
  actor: ServiceActor,
  input: { sampleId: string; speaker: SetSubjectSpeakerRequest["speaker"] },
): Promise<VoiceSampleDto & { requestId: string }> {
  const { sampleId } = SampleRefRequestSchema.parse({ sampleId: input.sampleId });
  const { speaker } = SetSubjectSpeakerRequestSchema.parse({ speaker: input.speaker });
  const requestId = randomUUID();
  return withActor(actor, async (tx) => {
    const sample = await tx
      .selectFrom("voice_samples")
      .select(["id", "workspace_id", "subject_id", "status", "metrics"])
      .where("id", "=", sampleId)
      .forUpdate()
      .executeTakeFirst();
    if (!sample || sample.status === "DELETED") throw new ServiceError("not_found", "sample_not_found");
    await requireAbac(tx, actor.accountId, sample.subject_id, "provision_replica", abacAudit(actor, "voice.subject_speaker", "voice_sample", sample.id));
    if (speaker !== null) {
      const labels = new Set((readSpeakers(sample.metrics) ?? []).map((span) => span.speaker));
      if (!labels.has(speaker)) throw new ServiceError("invalid", "speaker_unknown");
    }
    const row = await tx
      .updateTable("voice_samples")
      .set({ subject_speaker: speaker })
      .where("id", "=", sample.id)
      .returning(["id", "status", "metrics", "source", "duration_ms", "transcript_language", "subject_speaker", "created_at"])
      .executeTakeFirstOrThrow();
    await sql`select app.bump_policy_epoch(${sample.subject_id}::uuid, ${"voice.subject_speaker"})`.execute(tx);
    await sql`
      insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, trace_id)
      values (${sample.workspace_id}, ${actor.accountId}, ${"voice.subject_speaker"}, ${"voice_sample"}, ${sample.id}, ${"OK"}, ${actor.traceId ?? null})
    `.execute(tx);
    return { ...toSampleDto(row), requestId };
  }).catch(rethrowService);
}

/** Up to this much of one voice, so a keeper can hear who it is before choosing. */
const SPEAKER_CLIP_MAX_MS = 8_000;
const SPEAKER_CLIP_MIN_PIECE_MS = 600;

/**
 * A short WAV of one diarized voice in a take, from its earliest spans. The keeper's own upload, read under their
 * access; it is never synthetic audio and never leaves this request.
 */
export async function speakerClip(
  actor: ServiceActor,
  input: { sampleId: string; speaker: string },
): Promise<{ bytes: Uint8Array; mime: "audio/wav" }> {
  const { sampleId } = SampleRefRequestSchema.parse({ sampleId: input.sampleId });
  const { speaker } = SetSubjectSpeakerRequestSchema.parse({ speaker: input.speaker });
  if (speaker === null) throw new ServiceError("invalid", "speaker_unknown");
  const row = await withActor(actor, async (tx) => {
    const sample = await tx
      .selectFrom("voice_samples")
      .select(["id", "subject_id", "status", "metrics", "object_key"])
      .where("id", "=", sampleId)
      .executeTakeFirst();
    if (!sample || sample.status === "DELETED") throw new ServiceError("not_found", "sample_not_found");
    await requireAbac(tx, actor.accountId, sample.subject_id, "provision_replica", abacAudit(actor, "voice.speaker_clip", "voice_sample", sample.id));
    return sample;
  }).catch(rethrowService);
  const spans = (readSpeakers(row.metrics) ?? []).filter((span) => span.speaker === speaker);
  if (spans.length === 0) throw new ServiceError("invalid", "speaker_unknown");
  const bytes = await readObjectBytes({ key: row.object_key, maxBytes: MAX_SAMPLE_BYTES });
  const parsed = parseWav(bytes, { minMs: 1000, maxMs: MAX_SAMPLE_MS, minRate: PHONE_MIN_SAMPLE_RATE, maxChannels: 2 });
  if (!parsed.ok) throw new ServiceError("conflict", "sample_unreadable");
  const { samples, sampleRate } = parsed.wav;
  const pieces: Float32Array[] = [];
  let taken = 0;
  for (const span of [...spans].sort((a, b) => a.startMs - b.startMs)) {
    if (taken >= SPEAKER_CLIP_MAX_MS) break;
    const length = Math.min(span.endMs - span.startMs, SPEAKER_CLIP_MAX_MS - taken);
    if (length < SPEAKER_CLIP_MIN_PIECE_MS) continue;
    const start = Math.max(0, Math.floor((span.startMs / 1000) * sampleRate));
    const end = Math.min(samples.length, start + Math.floor((length / 1000) * sampleRate));
    if (end <= start) continue;
    pieces.push(samples.subarray(start, end));
    taken += length;
  }
  if (pieces.length === 0) throw new ServiceError("conflict", "speaker_too_short");
  const gap = new Float32Array(Math.round(sampleRate * 0.25));
  const total = pieces.reduce((n, piece) => n + piece.length, 0) + gap.length * (pieces.length - 1);
  const out = new Float32Array(total);
  let at = 0;
  pieces.forEach((piece, index) => {
    if (index > 0) at += gap.length;
    out.set(piece, at);
    at += piece.length;
  });
  return { bytes: encodeWav(out, sampleRate), mime: "audio/wav" };
}

export async function deleteVoiceSample(
  actor: ServiceActor,
  input: SampleRefRequest,
  opts?: ServiceOpts,
): Promise<{ id: string; status: "DELETED"; requestId: string }> {
  let deletedObjectKey: string | null = null;
  const result = await runMutation(actor, input, SampleRefRequestSchema, opts, {
    route: "voice.sample_delete",
    auditAction: "voice.sample_delete",
    targetType: "voice_sample",
    targetId: input.sampleId,
  }, {
    resolveWorkspaceId: (tx, v) => resolveSampleWorkspace(tx, v.sampleId),
    body: async (tx, requestId, validated, audit) => {
      const sample = await tx
        .selectFrom("voice_samples")
        .select(["id", "subject_id", "workspace_id", "status", "object_key"])
        .where("id", "=", validated.sampleId)
        .forUpdate()
        .executeTakeFirst();
      if (!sample) throw new ServiceError("not_found", "sample_not_found");
      audit.setWorkspaceId(sample.workspace_id);
      await requireAbac(tx, actor.accountId, sample.subject_id, "provision_replica", abacAudit(actor, "voice.sample_delete", "voice_sample", sample.id));
      if (sample.status !== "DELETED") {
        await tx
          .updateTable("voice_samples")
          .set({ status: "DELETED", deleted_at: sql<Date>`now()`, transcript: null })
          .where("id", "=", sample.id)
          .execute();
        const bumped = await sql<{ epoch: number | string }>`
          select app.bump_policy_epoch(${sample.subject_id}::uuid, ${"voice.sample_delete"}) as epoch
        `.execute(tx);
        const epoch = bumped.rows[0]?.epoch !== undefined ? Number(bumped.rows[0].epoch) : null;
        audit.setPolicyEpoch(epoch);
        deletedObjectKey = sample.object_key ?? null;
      }
      return { id: sample.id, status: "DELETED" as const, requestId, workspaceId: sample.workspace_id };
    },
  });
  if (deletedObjectKey) {
    // Best-effort S3 delete strictly after commit so no Postgres transaction is held open across storage I/O.
    await deleteObjectWithReceipt({ key: deletedObjectKey }).catch(() => undefined);
  }
  return result;
}

// ---------- replicas ----------

/**
 * Creates the voice and runs the strict quality gate: clone from the best accepted samples, speak fixed probes
 * in the new voice, transcribe them, and approve only when the round trip meets the bar. A voice that fails is
 * deleted at the provider and the replica records why.
 */
export async function createVoiceReplica(
  actor: ServiceActor,
  input: CreateVoiceReplicaRequest,
  opts?: ServiceOpts,
): Promise<VoiceReplicaDto & { requestId: string }> {
  const validated = CreateVoiceReplicaRequestSchema.parse(input);
  const requestId = randomUUID();
  const idemKey = opts?.idempotencyKey;
  const requestHash = idemKey ? hashRequest(validated) : "";
  const route = "voice.replica_create";
  // Fail closed: without the speaker model the cut cannot be verified and the likeness cannot be measured. Refuse before any voice exists.
  assertNoTestOverridesInProduction();
  const speaker = runtime.speaker ?? (await ensureSpeakerVerifier());
  if (!speaker) throw new ServiceError("conflict", "speaker_verifier_unavailable");

  const prep = await withActor(actor, async (tx) => {
    const { workspaceId } = await requireAbac(
      tx,
      actor.accountId,
      validated.subjectId,
      "provision_replica",
      abacAudit(actor, "voice.replica_create", "subject", validated.subjectId),
    );
    if (idemKey) {
      const existing = await tx
        .selectFrom("idempotency_keys")
        .select(["request_sha256", "response"])
        .where("actor_id", "=", actor.accountId)
        .where("route", "=", route)
        .where("key", "=", idemKey)
        .executeTakeFirst();
      if (existing) {
        if (existing.request_sha256 !== requestHash) {
          throw new ServiceError("idempotency_mismatch", "idempotency_mismatch");
        }
        if (existing.response && typeof existing.response === "object") {
          return { kind: "replay" as const, replay: existing.response as VoiceReplicaDto & { requestId?: string } };
        }
        throw new ServiceError("conflict", "idempotency_incomplete");
      }
    }
    const consent = await tx
      .selectFrom("consent_state")
      .select(["version", "state", "scope_json"])
      .where("subject_id", "=", validated.subjectId)
      .where("purpose", "=", "voice_replica")
      .executeTakeFirst();
    const terms = (consent?.scope_json as { terms_version?: unknown } | null)?.terms_version;
    if (consent?.state !== "ACTIVE" || terms !== VOICE_TERMS_VERSION) throw new ServiceError("conflict", "voice_terms_required");
    const busy = await tx
      .selectFrom("replicas")
      .select("id")
      .where("subject_id", "=", validated.subjectId)
      .where("modality", "=", "VOICE")
      .where("state", "in", ["ELIGIBILITY_PENDING", "PROVISIONING", "VALIDATING"])
      .executeTakeFirst();
    if (busy) throw new ServiceError("conflict", "voice_build_in_progress");
    const subject = await tx
      .selectFrom("subjects")
      .select(["locale"])
      .where("id", "=", validated.subjectId)
      .executeTakeFirstOrThrow();
    const samples = await tx
      .selectFrom("voice_samples")
      .select(["id", "object_key", "duration_ms", "metrics", "transcript", "transcript_language", "subject_speaker"])
      .where("subject_id", "=", validated.subjectId)
      .where("status", "=", "ACCEPTED")
      .orderBy("id")
      .execute();
    const speechMs = samples.reduce((sum, row) => {
      const active = (row.metrics as { metrics?: SampleMetrics } | null)?.metrics?.activeSpeechMs ?? 0;
      return sum + Math.round(active);
    }, 0);
    const spoken = spokenLanguagesFor(validated.language, subject.locale, samples.map((row) => row.transcript_language));
    if (speechMs < minCloneSpeechMsFor(spoken)) throw new ServiceError("conflict", "not_enough_speech");
    return { kind: "ok" as const, workspaceId, consentVersion: consent.version, locale: subject.locale, samples, spoken };
  }).catch(rethrowService);
  if (prep.kind === "replay") {
    return { ...prep.replay, requestId: prep.replay.requestId ?? requestId };
  }

  const deps = voiceDeps(actor, prep.workspaceId);
  const candidates = await cutCandidatesFor(prep.samples);
  const cut = await selectCleanCut(candidates, deps.speaker, { heldOutMinMs: heldOutMinMsFor(prep.spoken) });
  // A recording with two voices and no chosen person is left out (critique V3-2); say so instead of "too short".
  if (!cut) throw new ServiceError("conflict", cutRefusal(candidates) ?? "cut_too_short");

  const cloner = createCloner(deps);
  const provider = "fish_audio";

  const stagedReplica = await withActor(actor, async (tx) => {
    const { replay } = await beginIdempotent(
      tx,
      actor.accountId,
      route,
      idemKey,
      requestHash,
      (row) => (row && typeof row === "object" ? (row as VoiceReplicaDto & { requestId?: string }) : null),
    );
    if (replay) return { kind: "replay" as const, replay };
    const inserted = await tx
      .insertInto("replicas")
      .values({
        workspace_id: prep.workspaceId,
        subject_id: validated.subjectId,
        modality: "VOICE",
        provider_id: provider,
        consent_version: prep.consentVersion,
        display_name: validated.displayName,
        language: validated.language,
        created_by: actor.accountId,
      })
      .returning(["id"])
      .executeTakeFirstOrThrow();
    await moveReplica(tx, inserted.id, "DISABLED", "request", {});
    const row = await moveReplica(tx, inserted.id, "ELIGIBILITY_PENDING", "begin_provisioning", {});
    await sql`
      insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, trace_id)
      values (${prep.workspaceId}, ${actor.accountId}, ${"voice.replica_create"}, ${"replica"}, ${inserted.id}, ${"OK"}, ${actor.traceId ?? null})
    `.execute(tx);
    return { kind: "ok" as const, row };
  }).catch(rethrowService);
  if (stagedReplica.kind === "replay") {
    return { ...stagedReplica.replay, requestId: stagedReplica.replay.requestId ?? requestId };
  }
  const replica = stagedReplica.row;

  const listening = normaliseLoudness(cut.samples, cut.sampleRate);
  const listeningWav = encodeWav(listening.samples, cut.sampleRate);
  const cutKey = voiceCutObjectKey(prep.workspaceId, validated.subjectId, replica.id);
  await putObjectBytes({ key: cutKey, bytes: listeningWav, contentType: "audio/wav" });

  const samples: FishSample[] = [
    {
      bytes: cut.wav,
      mime: "audio/wav",
      filename: "cut.wav",
      durationMs: cut.totalMs,
      transcript: trainingTranscript(cut.spans, prep.samples),
    },
  ];

  let cloned: Awaited<ReturnType<typeof cloner.clone>>;
  try {
    cloned = await cloner.clone({
      label: `${replicaLabelPrefix(replica.id)}${randomUUID().slice(0, 8)}`,
      samples,
      language: validated.language,
      prefer: "fish_audio",
      memorial: true,
    });
    if (cloned.ref.provider !== "fish_audio") {
      await cloner.remove(cloned.ref).catch(() => undefined);
      throw new ServiceError("conflict", "clone_vendor_refused");
    }
  } catch (e) {
    const code =
      e instanceof ServiceError && e.message === "clone_vendor_refused"
        ? "clone_vendor_refused"
        : isVoiceError(e)
          ? `clone_${e.code}`
          : "clone_error";
    const result = await withActor(actor, async (tx) => {
      const failed = await moveReplica(tx, replica.id, "PROVISIONING", "fail", {}, { failure_code: code });
      const dto = { ...toReplicaDto(failed), requestId };
      await completeIdempotent(tx, actor.accountId, route, idemKey, 201, dto);
      return dto;
    }).catch(rethrowService);
    return result;
  }

  const ref = formatVoiceRef(cloned.ref);
  const validating = await withActor(actor, async (tx) => {
    const current = await loadReplica(tx, replica.id, true);
    if (current.state !== "PROVISIONING") return null;
    return moveReplica(tx, replica.id, "PROVISIONING", "provisioned", {}, {
      opaque_provider_ref: ref,
      languages: cloned.languages.slice(0, 16),
    });
  }).catch(rethrowService);
  if (!validating) {
    await cloner.remove(cloned.ref).catch(() => undefined);
    const result = await withActor(actor, async (tx) => {
      const row = await loadReplica(tx, replica.id);
      const dto = { ...toReplicaDto(row), requestId };
      await completeIdempotent(tx, actor.accountId, route, idemKey, 201, dto);
      return dto;
    });
    return result;
  }

  const spoken = prep.spoken;
  // The speaker reference is the training cut the clone was built from. Held-out audio is scored against it and is never part of it.
  const referenceAudio = trainingReferenceWavs(cut.samples, cut.sampleRate);
  const heldOutAudio = cut.heldOut.map((piece) => encodeWav(piece.samples, piece.sampleRate));
  let quality: VoiceQuality;
  try {
    quality = await evaluateVoice(deps, cloned.ref, spoken, {
      bandLimited: cut.bandLimited,
      referenceAudio,
      heldOutAudio,
      heldOutShort: cut.heldOutMs < heldOutMinMsFor(spoken),
      cut: {
        verification: cut.verification,
        spans: cut.spans,
        totalMs: cut.totalMs,
        sha256: cut.sha256,
        objectKey: cutKey,
        heldOutMs: cut.heldOutMs,
        acceptedBy: null,
        acceptedAt: null,
      },
    });
  } catch (e) {
    const code = isVoiceError(e) ? `evaluation_${e.code}` : "evaluation_error";
    await cloner.remove(cloned.ref).catch(() => undefined);
    const result = await withActor(actor, async (tx) => {
      const failed = await moveReplica(tx, replica.id, "VALIDATING", "fail", {}, { failure_code: code });
      const dto = { ...toReplicaDto(failed), requestId };
      await completeIdempotent(tx, actor.accountId, route, idemKey, 201, dto);
      return dto;
    }).catch(rethrowService);
    return result;
  }

  const drop = quality.roundTripPass !== true || quality.speakerCriterion === "fail";
  if (drop) await cloner.remove(cloned.ref).catch(() => undefined);
  const result = await withActor(actor, async (tx) => {
    const done = drop
      ? await moveReplica(tx, replica.id, "VALIDATING", "fail", {}, { quality, failure_code: "quality_below_bar" })
      : await moveReplica(tx, replica.id, "VALIDATING", "approve", {}, { quality });
    const dto = { ...toReplicaDto(done), requestId };
    await completeIdempotent(tx, actor.accountId, route, idemKey, 201, dto);
    return dto;
  }).catch(rethrowService);
  return result;
}

/**
 * Median loudness gain prior (dB) to shift a replica's raw Fish output to `-16 LUFS`, clamped to `[-9, +9] dB`.
 * Ignores silent/invalid readings at or below the BS.1770 `-70 LUFS` absolute gate.
 */
export function computeCalibratedGainDb(measuredLufs: readonly number[]): number | null {
  const valid = measuredLufs.filter((v) => Number.isFinite(v) && v > -70).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  const medianLufs = valid.length % 2 === 1 ? valid[mid]! : (valid[mid - 1]! + valid[mid]!) / 2;
  const clamped = Math.max(STREAM_INITIAL_MIN_GAIN_DB, Math.min(STREAM_INITIAL_MAX_GAIN_DB, TARGET_LUFS - medianLufs));
  return Math.round(clamped * 100) / 100;
}

async function evaluateVoice(
  deps: VoiceDeps,
  ref: VoiceRef,
  languages: readonly ("en" | "vi")[],
  input: {
    bandLimited: boolean;
    referenceAudio: readonly Uint8Array[];
    heldOutAudio: readonly Uint8Array[];
    heldOutShort: boolean;
    cut: VoiceQuality["cut"];
    /** Fish model for every probe. Omit it to use the configured default. */
    model?: string;
    /** Called with the wall time of each successful probe synthesis (activation probes only). */
    onSynthesis?: (ms: number) => void;
  },
): Promise<VoiceQuality> {
  const raw = createSynthesiser(deps);
  const probeLufs: number[] = [];
  const tts: typeof raw = {
    speak: async (voice, text, opts) => {
      const started = Date.now();
      const out = await raw.speak(voice, text, {
        ...opts,
        audience: "memorial",
        format: opts?.format ?? "wav",
        normalize: opts?.normalize ?? false,
        ...(input.model ? { model: input.model } : {}),
      });
      input.onSynthesis?.(Date.now() - started);
      if (out.mime === "audio/wav") {
        const parsed = parseWav(out.bytes, { minMs: 200 });
        if (parsed.ok) {
          const reading = measureLoudness(parsed.wav.samples, parsed.wav.sampleRate);
          if (Number.isFinite(reading.integratedLufs) && reading.integratedLufs > -70) {
            probeLufs.push(reading.integratedLufs);
          }
        }
      }
      return out;
    },
  };
  const stt = createTranscriber(deps);
  // A hold shorter than the floor needs cannot be measured. The speaker check then stays not measured, which is never a pass.
  const speaker = input.heldOutShort ? undefined : deps.speaker;
  const runs = [];
  for (const lang of languages) {
    runs.push(
      await evaluateClone(tts, stt, ref, lang, {
        speaker,
        referenceAudio: input.referenceAudio,
        heldOutAudio: input.heldOutAudio,
      }),
    );
  }
  const probes = runs.flatMap((run) => run.probes.map((probe) => ({ ...probe, lang: run.lang })));
  const tones = runs.map((run) => run.meanToneErrorRate).filter((x): x is number => x !== null);
  const roundTripPass = runs.every((run) => {
    const bar = cloneRoundTripThresholds(run.lang).maxTokenErrorRate;
    return run.probes.length > 0 && run.probes.every((probe) => probe.pass && probe.scriptOk) && run.meanTokenErrorRate <= bar;
  });
  // Any failed language fails the speaker check. Any unmeasured language leaves it unmeasured. Only all-pass is a pass.
  const criteria = runs.map((run) => run.speakerCriterion);
  const speakerCriterion: "pass" | "fail" | "not_measured" =
    runs.length === 0 || criteria.includes("not_measured")
      ? "not_measured"
      : criteria.includes("fail")
        ? "fail"
        : "pass";
  const measuredSimilarities = runs.flatMap((run) => (typeof run.speakerSimilarity === "number" ? [run.speakerSimilarity] : []));
  const speakerSimilarity = speakerCriterion === "not_measured" || measuredSimilarities.length === 0 ? null : Math.min(...measuredSimilarities);
  const flags = new Set<"similarity_unmeasured" | "band_limited" | "held_out_short">();
  if (speakerCriterion === "not_measured") flags.add("similarity_unmeasured");
  if (input.heldOutShort) flags.add("held_out_short");
  if (input.bandLimited) flags.add("band_limited");
  const pass = roundTripPass && speakerCriterion === "pass";
  const speakerReason = runs.find((run) => run.speakerReason)?.speakerReason ?? null;
  const floors = runs.flatMap((run) => (run.speakerFloor != null ? [run.speakerFloor] : []));
  const speakerFloor = floors.length ? Math.max(...floors) : null;
  const speakerWindowCount = runs.length ? Math.min(...runs.map((run) => run.speakerWindowCount)) : 0;
  const calibratedGainDb = computeCalibratedGainDb(probeLufs);
  return VoiceQualitySchema.parse({
    lang: languages[0] ?? "en",
    pass,
    roundTripPass,
    meanTokenErrorRate: runs.length ? Math.max(...runs.map((run) => run.meanTokenErrorRate)) : 1,
    meanToneErrorRate: tones.length ? Math.max(...tones) : null,
    bandLimited: input.bandLimited,
    speakerSimilarity,
    speakerCriterion,
    speakerFloor,
    speakerWindowCount,
    ...(speakerReason ? { speakerReason } : {}),
    flags: [...flags],
    spokenLanguages: [...languages],
    probes,
    evaluatedAt: new Date().toISOString(),
    ...(calibratedGainDb !== null ? { calibratedGainDb } : {}),
    cut: input.cut,
    playedLines: [],
  });
}

type ChosenSample = {
  id: string;
  objectKey: string;
  durationMs: number;
  activeMs: number;
  transcript: string | null;
  bandLimited: boolean;
};

/** Wideband first, then highest SNR. Up to 3 minutes of speech and ten files. */
export function chooseCloneSamples(
  rows: readonly { id: string; object_key: string; duration_ms: number; metrics: unknown; transcript: string | null }[],
): ChosenSample[] {
  const scored = rows
    .map((r) => {
      const m = (r.metrics as { metrics?: SampleMetrics } | null)?.metrics;
      const rate = m?.sampleRate;
      return {
        r,
        snr: m?.snrDb ?? 0,
        active: Math.round(m?.activeSpeechMs ?? 0),
        bandLimited: typeof rate === "number" && isBandLimitedSampleRate(rate),
      };
    })
    .sort((a, b) => Number(a.bandLimited) - Number(b.bandLimited) || b.snr - a.snr);
  const out: ChosenSample[] = [];
  let total = 0;
  for (const s of scored) {
    if (out.length >= CLONE_MAX_FILES || total >= CLONE_SPEECH_CAP_MS) break;
    out.push({
      id: s.r.id,
      objectKey: s.r.object_key,
      durationMs: s.r.duration_ms,
      activeMs: s.active,
      transcript: s.r.transcript,
      bandLimited: s.bandLimited,
    });
    total += s.active;
  }
  return out;
}

/** Parsed cut candidates for accepted samples, in the order given. Unreadable or out-of-range files are left out. */
async function cutCandidatesFor(
  rows: readonly { id: string; object_key: string; metrics: unknown; subject_speaker: string | null }[],
): Promise<CutCandidate[]> {
  const candidates: CutCandidate[] = [];
  for (const row of rows) {
    const bytes = await readObjectBytes({ key: row.object_key, maxBytes: MAX_SAMPLE_BYTES });
    const parsed = parseWav(bytes, { minMs: 1000, maxMs: MAX_SAMPLE_MS, minRate: PHONE_MIN_SAMPLE_RATE, maxChannels: 2 });
    if (!parsed.ok) continue;
    candidates.push(toCutCandidate(row, parsed.wav.samples, parsed.wav.sampleRate));
  }
  return candidates;
}

/** What the speaker check is measured against: the same training reference and held-out windows the quality gate used. */
export interface FishProbeReference {
  referenceAudio: readonly Uint8Array[];
  heldOutAudio: readonly Uint8Array[];
  bandLimited: boolean;
  heldOutShort: boolean;
}

export interface FishModelProbeInput {
  replicaId: string;
  model: FishMemorialModel;
  ref: VoiceRef;
  languages: readonly ("en" | "vi")[];
  reference: FishProbeReference;
}

export type FishModelProbeRunner = (input: FishModelProbeInput) => Promise<FishModelCandidate>;

/**
 * Probes every memorial model against the same reference and probe lines, then chooses one (fish-model.ts).
 * Probes run one at a time. A probe that throws is recorded as unmeasured for that model, so it can never be chosen.
 */
export async function selectFishModelWithProbes(
  input: { replicaId: string; ref: VoiceRef; languages: readonly ("en" | "vi")[]; reference: FishProbeReference; env?: Record<string, string | undefined> },
  probe: FishModelProbeRunner,
): Promise<{ model: FishMemorialModel; candidates: FishModelCandidate[] }> {
  const candidates: FishModelCandidate[] = [];
  const allowed = memorialFishModels(input.env ?? process.env);
  for (const model of allowed) {
    try {
      const measured = await probe({ ...input, model });
      candidates.push({ ...measured, model });
    } catch {
      candidates.push({ model, medianTotalMs: null, likenessPass: false, roundTripPass: false });
    }
  }
  return { model: chooseFishModel(candidates, allowed), candidates };
}

/** The production probe: the same round-trip and likeness gate the replica was built with, run for one Fish model. */
async function productionFishModelProbe(deps: VoiceDeps, input: FishModelProbeInput): Promise<FishModelCandidate> {
  const synthMs: number[] = [];
  const quality = await evaluateVoice(deps, input.ref, [...input.languages], {
    bandLimited: input.reference.bandLimited,
    referenceAudio: input.reference.referenceAudio,
    heldOutAudio: input.reference.heldOutAudio,
    heldOutShort: input.reference.heldOutShort,
    cut: undefined,
    model: input.model,
    onSynthesis: (ms) => synthMs.push(ms),
  });
  return {
    model: input.model,
    medianTotalMs: medianMs(synthMs),
    likenessPass: quality.speakerCriterion === "pass",
    roundTripPass: quality.roundTripPass === true,
    calibratedGainDb: quality.calibratedGainDb ?? null,
  };
}

/**
 * Probes the Fish models against a rebuilt cut. The cut must hash to the one the replica was built with, or the
 * likeness rule would measure different audio: on a mismatch, or no cut, nothing is probed and the result is null,
 * so activation keeps the default model (ADR 0011). It does not refuse activation.
 */
export async function selectFishModelForCut(
  input: {
    replicaId: string;
    ref: VoiceRef;
    languages: readonly ("en" | "vi")[];
    cut: CleanCut | null;
    expectedSha: string;
    env?: Record<string, string | undefined>;
  },
  probe: FishModelProbeRunner,
): Promise<{ model: FishMemorialModel; candidates: FishModelCandidate[] } | null> {
  const { cut, expectedSha, ...rest } = input;
  if (!cut || cut.sha256 !== expectedSha) return null;
  const reference: FishProbeReference = {
    referenceAudio: trainingReferenceWavs(cut.samples, cut.sampleRate),
    heldOutAudio: cut.heldOut.map((piece) => encodeWav(piece.samples, piece.sampleRate)),
    bandLimited: cut.bandLimited,
    heldOutShort: cut.heldOutMs < heldOutMinMsFor(rest.languages),
  };
  return selectFishModelWithProbes({ ...rest, reference }, probe);
}

/** Rebuilds the reference cut from the accepted samples. Returns null when it cannot be rebuilt. */
async function loadActivationCut(
  actor: ServiceActor,
  subjectId: string,
  languages: readonly string[],
): Promise<CleanCut | null> {
  const rows = await withActor(actor, (tx) =>
    tx
      .selectFrom("voice_samples")
      .select(["id", "object_key", "metrics", "subject_speaker"])
      .where("subject_id", "=", subjectId)
      .where("status", "=", "ACCEPTED")
      .orderBy("id")
      .execute(),
  ).catch(rethrowService);
  assertNoTestOverridesInProduction();
  const speaker = runtime.speaker ?? (await ensureSpeakerVerifier());
  if (!speaker) return null;
  return selectCleanCut(await cutCandidatesFor(rows), speaker, { heldOutMinMs: heldOutMinMsFor(languages) });
}

/**
 * Chooses the replica's Fish model before the activation transaction, so no paid probe runs inside it (ADR 0011 amendment
 * 2026-12-02). Only a Fish voice with no recorded choice, not yet ACTIVE and with no activation gaps is probed. Anything
 * else returns null, and activation keeps the paid default.
 */
async function chooseActivationFishModel(
  actor: ServiceActor,
  input: ReplicaRefRequest,
): Promise<{ replicaId: string; model: FishMemorialModel; calibratedGainDb?: number } | null> {
  const { replicaId } = ReplicaRefRequestSchema.parse(input);
  const replica = await withActor(actor, async (tx) => {
    // Enforce step-up before any external model probes or storage reads run.
    await assertStepUpFresh(tx, actor.accountId, actor.sessionFingerprint);
    const row = await loadReplica(tx, replicaId);
    await requireAbac(tx, actor.accountId, row.subject_id, "provision_replica", abacAudit(actor, "voice.replica_activate", "replica", row.id));
    return row;
  }).catch(rethrowService);
  if (replica.provider_id !== "fish_audio" || replica.fish_model || replica.state === "ACTIVE") return null;
  if (activationGaps(activationInput(replica.quality)).length > 0) return null;
  const quality = VoiceQualitySchema.safeParse(replica.quality);
  const ref = replica.opaque_provider_ref ? parseVoiceRef(replica.opaque_provider_ref) : null;
  if (!quality.success || !quality.data.cut || !ref || ref.provider !== "fish_audio") return null;
  const languages = quality.data.spokenLanguages ?? [];
  if (languages.length === 0) return null;
  // Refuse before any paid probe when a deceased person's voice has no heir attestation (ADR 0007 amendment, mission X2).
  await withActor(actor, (tx) => requireCurrentHeirAttestation(tx, replica.subject_id)).catch(rethrowService);
  assertNoTestOverridesInProduction();
  const cut = await loadActivationCut(actor, replica.subject_id, languages);
  const deps = voiceDeps(actor, replica.workspace_id);
  const probe: FishModelProbeRunner = runtime.fishModelProbe ?? ((probeInput) => productionFishModelProbe(deps, probeInput));
  const selected = await selectFishModelForCut({ replicaId, ref, languages, cut, expectedSha: quality.data.cut.sha256 }, probe);
  if (!selected) return null;
  const { model, candidates } = selected;
  const winning = candidates.find((c) => c.model === model);
  const calibratedGainDb =
    typeof winning?.calibratedGainDb === "number" && Number.isFinite(winning.calibratedGainDb)
      ? Math.max(STREAM_INITIAL_MIN_GAIN_DB, Math.min(STREAM_INITIAL_MAX_GAIN_DB, winning.calibratedGainDb))
      : undefined;
  return { replicaId, model, ...(calibratedGainDb !== undefined ? { calibratedGainDb } : {}) };
}

/** The cloner listened to the previews and accepts the voice; only one voice per person is ACTIVE. */
export async function activateVoice(actor: ServiceActor, input: ReplicaRefRequest, opts?: ServiceOpts): Promise<VoiceReplicaDto & { requestId: string }> {
  const chosen = await chooseActivationFishModel(actor, input);
  return runMutation(actor, input, ReplicaRefRequestSchema, opts, {
    route: "voice.activate",
    auditAction: "voice.replica_activate",
    targetType: "replica",
    targetId: input.replicaId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: (tx, v) => resolveReplicaWorkspace(tx, v.replicaId),
    body: async (tx, requestId, validated) => {
      const replica = await loadReplica(tx, validated.replicaId, true);
      await requireAbac(tx, actor.accountId, replica.subject_id, "provision_replica", abacAudit(actor, "voice.replica_activate", "replica", replica.id));
      const gaps = activationGaps(activationInput(replica.quality));
      if (gaps.length > 0) throw new ServiceError("conflict", "activation_blocked", gaps);
      await requireCurrentHeirAttestation(tx, replica.subject_id);
      const others = await tx
        .selectFrom("replicas")
        .select("id")
        .where("subject_id", "=", replica.subject_id)
        .where("modality", "=", "VOICE")
        .where("state", "=", "ACTIVE")
        .where("id", "<>", replica.id)
        .execute();
      for (const o of others) await moveReplica(tx, o.id, "ACTIVE", "suspend", {});
      const fishChoice: Record<string, unknown> =
        chosen && chosen.replicaId === replica.id && !replica.fish_model ? { fish_model: chosen.model } : {};
      if (chosen && chosen.replicaId === replica.id && chosen.calibratedGainDb !== undefined) {
        const parsedQuality = VoiceQualitySchema.safeParse(replica.quality);
        if (parsedQuality.success) {
          fishChoice.quality = JSON.parse(
            JSON.stringify(VoiceQualitySchema.parse({ ...parsedQuality.data, calibratedGainDb: chosen.calibratedGainDb })),
          );
        }
      }
      const row = await moveReplica(tx, replica.id, replica.state as ReplicaState, "activate", {}, fishChoice);
      return { ...toReplicaDto(row), requestId, workspaceId: replica.workspace_id };
    },
  });
}

export async function suspendVoice(actor: ServiceActor, input: ReplicaRefRequest, opts?: ServiceOpts): Promise<VoiceReplicaDto & { requestId: string }> {
  return runMutation(actor, input, ReplicaRefRequestSchema, opts, {
    route: "voice.suspend",
    auditAction: "voice.replica_suspend",
    targetType: "replica",
    targetId: input.replicaId,
  }, {
    resolveWorkspaceId: (tx, v) => resolveReplicaWorkspace(tx, v.replicaId),
    body: async (tx, requestId, validated) => {
      const replica = await loadReplica(tx, validated.replicaId, true);
      await requireAbac(tx, actor.accountId, replica.subject_id, "suspend_replica", abacAudit(actor, "voice.replica_suspend", "replica", replica.id));
      const row = await moveReplica(tx, replica.id, replica.state as ReplicaState, "suspend", {});
      return { ...toReplicaDto(row), requestId, workspaceId: replica.workspace_id };
    },
  });
}

/**
 * Deletes the voice at the provider, then marks the replica DELETED. Safe to call again after a failure.
 *
 * Enforces a fresh email step-up grant (`assertStepUpFresh`) and ABAC `suspend_replica` authorisation through
 * `runMutation` before any database change or external provider call. The transaction commits `DELETING`, the
 * `policy_epoch` bump and the audit event before calling the speech provider, so no Postgres transaction is held
 * open across network I/O.
 */
export async function deleteVoice(
  actor: ServiceActor,
  input: ReplicaRefRequest,
  opts?: ServiceOpts,
): Promise<VoiceReplicaDto & { requestId: string }> {
  const stagedRef: { providerRef: string | null; workspaceId: string | null } = {
    providerRef: null,
    workspaceId: null,
  };

  const staged = await runMutation(
    actor,
    input,
    ReplicaRefRequestSchema,
    opts,
    {
      route: "voice.delete",
      auditAction: "voice.replica_delete",
      targetType: "replica",
      targetId: input.replicaId,
      privilegedStepUp: true,
    },
    {
      requireStepUp: assertStepUpFresh,
      resolveWorkspaceId: (tx, v) => resolveReplicaWorkspace(tx, v.replicaId),
      body: async (tx, requestId, validated) => {
        const replica = await loadReplica(tx, validated.replicaId, true);
        await requireAbac(
          tx,
          actor.accountId,
          replica.subject_id,
          "suspend_replica",
          abacAudit(actor, "voice.replica_delete", "replica", replica.id),
        );
        let state = replica.state as ReplicaState;
        if (state === "DELETED") {
          return { ...toReplicaDto(replica), requestId, workspaceId: replica.workspace_id };
        }
        if (state === "PROVISIONING" || state === "VALIDATING") {
          throw new ServiceError("conflict", "voice_build_in_progress");
        }
        let row = replica;
        if (state !== "DELETING") {
          if (state === "ACTIVE") {
            state = (await moveReplica(tx, replica.id, "ACTIVE", "suspend", {})).state as ReplicaState;
          }
          row = await moveReplica(tx, replica.id, state, "begin_deletion", {});
        }
        const bumped = await sql<{ epoch: number | string }>`
          select app.bump_policy_epoch(${replica.subject_id}::uuid, ${"voice.replica_delete"}) as epoch
        `.execute(tx);
        const policyEpoch = bumped.rows[0]?.epoch !== undefined ? Number(bumped.rows[0].epoch) : undefined;
        stagedRef.providerRef = row.opaque_provider_ref;
        stagedRef.workspaceId = row.workspace_id;
        return {
          ...toReplicaDto(row),
          requestId,
          workspaceId: row.workspace_id,
          ...(policyEpoch !== undefined ? { policyEpoch } : {}),
        };
      },
      idempotencyResponse: (r) => {
        const { workspaceId: _ws, policyEpoch: _epoch, ...dto } = r as VoiceReplicaDto & {
          requestId: string;
          workspaceId?: string;
          policyEpoch?: number;
        };
        return dto;
      },
    },
  );

  const { workspaceId: _stagedWs, policyEpoch: _stagedEpoch, ...stagedDto } = staged as VoiceReplicaDto & {
    requestId: string;
    workspaceId?: string;
    policyEpoch?: number;
  };
  if (stagedDto.state === "DELETED") return stagedDto;

  // On an idempotent replay of a DELETING response, reload the live row in a short read so we either return the
  // already-purged DELETED state or finish removing a lingering provider voice.
  let providerRef: string | null = stagedRef.providerRef;
  let workspaceId: string | null = stagedRef.workspaceId;
  if (workspaceId === null) {
    const current = await withActor(actor, (tx) => loadReplica(tx, stagedDto.id)).catch(rethrowService);
    if (current.state === "DELETED") return { ...toReplicaDto(current), requestId: stagedDto.requestId };
    providerRef = current.opaque_provider_ref;
    workspaceId = current.workspace_id;
  }

  const ref = providerRef ? parseVoiceRef(providerRef) : null;
  if (ref) {
    await createCloner(voiceDeps(actor, workspaceId)).remove(ref).catch((e: unknown) => {
      throw mapVoiceError(e);
    });
  }
  await purgeSpeechCache(workspaceId, stagedDto.subjectId);

  const done = await withActor(actor, async (tx) => {
    const current = await loadReplica(tx, stagedDto.id, true);
    if (current.state === "DELETED") return current;
    return moveReplica(tx, current.id, "DELETING", "purged", { erasureVerified: true }, { opaque_provider_ref: null });
  }).catch(rethrowService);
  return { ...toReplicaDto(done), requestId: stagedDto.requestId };
}

/** Speaks one fixed preview line in the cloned voice. There is no free-text synthesis (ADR 0007). */
export async function previewVoice(
  actor: ServiceActor,
  input: PreviewVoiceRequest,
): Promise<{ bytes: Uint8Array; mime: string; aiLabel: true; headers: Record<string, string>; playbackToken?: string; requestId: string }> {
  const validated = PreviewVoiceRequestSchema.parse(input);
  const replica = await withActor(actor, async (tx) => {
    const r = await loadReplica(tx, validated.replicaId);
    await requireAbac(tx, actor.accountId, r.subject_id, "provision_replica", abacAudit(actor, "voice.preview", "replica", r.id));
    await assertVoiceNotWithdrawn(tx, r.subject_id);
    if (r.state !== "APPROVED" && r.state !== "ACTIVE" && r.state !== "SUSPENDED") throw new ServiceError("conflict", "voice_not_ready");
    return r;
  }).catch(rethrowService);
  const ref = replica.opaque_provider_ref ? parseVoiceRef(replica.opaque_provider_ref) : null;
  if (!ref) throw new ServiceError("conflict", "voice_not_ready");
  // MiniMax is bench-only (ADR 0009 amendment 1): no memorial playback until ADR 0011 admits it.
  if (ref.provider !== "fish_audio" && ref.provider !== "elevenlabs") throw new ServiceError("conflict", "voice_not_ready");
  const text = voicePreviewText(validated.language, validated.previewId);
  const deps = voiceDeps(actor, replica.workspace_id);
  const settings = voiceSettings(deps.env ?? process.env);
  const fishModel = resolveFishModel(replica.fish_model, fishPaidAllowed(deps.env ?? process.env));
  const model = ref.provider === "fish_audio" ? fishModel : settings.elevenTtsModel;
  const fish = ref.provider === "fish_audio";
  const cacheSettings = fish
    ? { ...memorialFishPlayback(1, fishModel), format: "wav" as const, normalize: false, sampleRate: null }
    : { latency: "normal" as const, format: "wav" as const, normalize: true, speed: 1, sampleRate: 24000, chunkLength: null };
  const digest = speechCacheDigest({ model: `${model}|lufs-16|spoken-1`, replicaId: replica.id, text, settings: cacheSettings });
  const ext = "wav";
  const objectKey = voiceSpeechCacheObjectKey(replica.workspace_id, replica.subject_id, digest, ext);
  assertNoTestOverridesInProduction();
  // A keeper may preview a suspended voice, never a withdrawn or deleted one.
  const cache = guardedByteCache(runtime.previewCache ?? objectByteCache(4_000_000), () =>
    voiceStillStands(actor, replica.subject_id, replica.id, ["APPROVED", "ACTIVE", "SUSPENDED"]),
  );
  try {
    const stored = await readThroughByteCache(cache, objectKey, "audio/wav", async () => {
      const synth = runtime.synthesiser ?? createSynthesiser(deps);
      const speechChunks = splitSpeechChunks(spokenText(text, validated.language));
      const chunks: Uint8Array[] = [];
      for (const chunk of speechChunks) {
        const out = await synth.speak(ref, chunk.text, {
          language: validated.language,
          audience: "memorial",
          format: "wav" as const,
          ...(fish ? { normalize: false, model: fishModel } : {}),
        });
        chunks.push(out.bytes);
      }
      // Both providers are joined and levelled to -16 LUFS here; the provider's own loudness is never played.
      return renderPlaybackWav(chunks, speechChunks.flatMap((chunk) => (chunk.after ? [chunk.after] : []))).bytes;
    });
    const secret = playbackSecret();
    const playbackToken = secret
      ? signPlaybackToken(
          {
            replicaId: replica.id,
            previewId: validated.previewId,
            language: validated.language,
            accountId: actor.accountId,
            exp: Date.now() + PLAYBACK_TOKEN_TTL_MS,
          },
          secret,
        )
      : undefined;
    // Synthetic audio leaves only with its provenance: the disclosure is written into the container and into headers (ADR 0007).
    const mime = "audio/wav";
    const tagged = tagSynthesisedAudio({ bytes: stored.bytes, mime, generator: { provider: ref.provider, model }, generatedAt: new Date() });
    return {
      bytes: tagged.bytes,
      mime,
      aiLabel: true,
      headers: tagged.headers,
      ...(playbackToken ? { playbackToken } : {}),
      requestId: randomUUID(),
    };
  } catch (e) {
    throw mapVoiceError(e);
  }
}

type MemorialSpokenInput = {
  workspaceId: string;
  subjectId: string;
  replicaId: string;
  ref: VoiceRef;
  spoken: string;
  language: "en" | "vi";
  segment?: number;
  /** The replica's recorded Fish model; null means the default (the free model unless paid use is on). */
  fishModel?: string | null;
  /** Replica-calibrated loudness gain prior (dB, [-9, +9]) for 0 ms cold anchor stall during PCM streaming. */
  calibratedGainDb?: number | null;
  /** Optional replica quality JSON (read for `quality.calibratedGainDb` when `calibratedGainDb` is omitted). */
  quality?: unknown;
  /** Invoked only on a cache miss, immediately before calling Fish synthesis (e.g., to reserve daily quota). */
  onCacheMiss?: () => Promise<void>;
  /** Fish prosody speed multiplier (0.7 to 1.3). Absent or 1 is the default voice; other values enter the cache key. */
  speed?: number;
};

function resolveMemorialSpeechPlan(actor: ServiceActor, input: MemorialSpokenInput) {
  assertNoTestOverridesInProduction();
  const deps = voiceDeps(actor, input.workspaceId);
  const env = deps.env ?? process.env;
  const fishModel = resolveFishModel(input.fishModel, fishPaidAllowed(env));
  const speed = input.speed === undefined ? 1 : Math.max(0.7, Math.min(1.3, input.speed));
  const cacheSettings = { ...memorialFishPlayback(speed, fishModel), format: "wav" as const, normalize: false, sampleRate: null };
  const allChunks = splitSpeechChunks(input.spoken);
  // A segment is one or more whole sentences, playable on its own; without one the whole line is rendered.
  const segments = speechSegments(allChunks);
  const picked = input.segment === undefined ? null : segments[input.segment];
  if (input.segment !== undefined && !picked) throw new ServiceError("not_found", "segment_not_found");
  const speechChunks = picked ? picked.chunks : allChunks;
  const text = speechChunks.map((chunk) => chunk.text).join(" ");
  const digest = speechCacheDigest({
    model: `${fishModel}|lufs-16|spoken-1${picked ? "|segment-1" : ""}`,
    replicaId: input.replicaId,
    text: picked ? text : input.spoken,
    settings: cacheSettings,
  });
  const objectKey = voiceSpeechCacheObjectKey(input.workspaceId, input.subjectId, digest, "wav");
  const cache = guardedByteCache(runtime.previewCache ?? objectByteCache(4_000_000), () =>
    voiceStillStands(actor, input.subjectId, input.replicaId, ["APPROVED", "ACTIVE"]),
  );
  return {
    deps,
    env,
    fishModel,
    speed,
    speechChunks,
    objectKey,
    cache,
    segmentCount: segments.length,
    gapAfterMs: picked ? picked.gapAfterMs : 0,
  };
}

function singleChunkStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let sent = false;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (!sent) {
        sent = true;
        controller.enqueue(bytes);
      } else {
        controller.close();
      }
    },
  });
}

function hasAiProvenanceTags(bytes: Uint8Array): boolean {
  try {
    const tags = readWavInfoTags(bytes);
    return Boolean(tags.ICMT && tags.ICMT.includes(AI_DISCLOSURE) && tags.ISFT);
  } catch {
    return false;
  }
}

function boundaryGapMs(boundary: SpeechBoundary | null): number {
  if (boundary === "sentence") return SENTENCE_GAP_MS;
  if (boundary === "clause") return CLAUSE_GAP_MS;
  return 0;
}

/**
 * Speaks one spoken-form string in a replica's Fish voice, through the same audio cache the preview uses.
 * Callers decide what text is allowed. The talk service passes only the server speech string of a committed line (ADR 0011 §2).
 */
export async function speakMemorialSpoken(
  actor: ServiceActor,
  input: MemorialSpokenInput,
): Promise<{ bytes: Uint8Array; mime: "audio/wav"; headers: Record<string, string>; durationMs: number; cacheHit: boolean; segmentCount: number; gapAfterMs: number }> {
  assertNoTestOverridesInProduction();
  if (input.ref.provider !== "fish_audio") throw new ServiceError("conflict", "voice_unavailable");
  const { deps, fishModel, speed, speechChunks, objectKey, cache, segmentCount, gapAfterMs } = resolveMemorialSpeechPlan(actor, input);
  try {
    const stored = await readThroughByteCache(cache, objectKey, "audio/wav", async () => {
      if (input.onCacheMiss) await input.onCacheMiss();
      const synth = runtime.synthesiser ?? createSynthesiser(deps);
      const chunks: Uint8Array[] = [];
      for (const chunk of speechChunks) {
        const out = await synth.speak(input.ref, chunk.text, {
          language: input.language,
          audience: "memorial",
          format: "wav",
          normalize: false,
          model: fishModel,
          ...(speed === 1 ? {} : { speed }),
        });
        chunks.push(out.bytes);
      }
      const inner = speechChunks.slice(0, -1).map((chunk) => chunk.after ?? "sentence");
      return renderPlaybackWav(chunks, inner).bytes;
    });
    const parsed = parseWav(stored.bytes);
    const tagged = tagSynthesisedAudio({
      bytes: stored.bytes,
      mime: "audio/wav",
      generator: { provider: "fish_audio", model: fishModel },
      generatedAt: new Date(),
    });
    return {
      bytes: tagged.bytes,
      mime: "audio/wav",
      headers: tagged.headers,
      durationMs: parsed.ok ? parsed.wav.durationMs : 0,
      cacheHit: stored.hit,
      segmentCount,
      gapAfterMs,
    };
  } catch (e) {
    throw mapVoiceError(e);
  }
}

export type MemorialPcmStream = {
  stream: ReadableStream<Uint8Array>;
  mime: "audio/wav";
  headers: Record<string, string>;
  sampleRate: number;
  segmentCount: number;
  gapAfterMs: number;
  cached: boolean;
  /** Resolves once the stream finishes (or is cancelled) and any cache write settles. Never rejects. */
  done: Promise<{ durationMs: number; completed: boolean }>;
};

/**
 * Streams one spoken-form string in a replica's Fish voice as a streaming RIFF/WAVE PCM stream with AI provenance
 * in both HTTP headers and the leading `LIST/INFO` chunk (ADR 0007). Checks the shared speech byte cache first;
 * on a miss, opens one Fish Live WebSocket session across the breath-group chunks via `synthesiseSpokenPcmLive`
 * (falling back transparently to HTTP `fishTtsPcmStream` if WS fails before the first PCM byte), pipes raw 24 kHz
 * Int16 LE PCM through `StreamingLoudnessNormaliser`, tees every emitted byte, and writes the finalised WAV to the
 * cache asynchronously on clean EOF.
 */
export async function streamMemorialSpokenPcm(
  actor: ServiceActor,
  input: MemorialSpokenInput & { signal?: AbortSignal },
): Promise<MemorialPcmStream> {
  assertNoTestOverridesInProduction();
  if (input.ref.provider !== "fish_audio") throw new ServiceError("conflict", "voice_unavailable");
  const { deps, fishModel, speed, speechChunks, objectKey, cache, segmentCount, gapAfterMs } = resolveMemorialSpeechPlan(actor, input);
  if (speechChunks.length === 0) throw new ServiceError("invalid", "voice_invalid_request");

  const provenance = { generator: { provider: "fish_audio" as const, model: fishModel }, generatedAt: new Date() };
  const headers = aiProvenanceHeaders(provenance);

  try {
    const cachedRaw = await cache.read(objectKey);
    if (cachedRaw && cachedRaw.byteLength >= 64) {
      // Cached clips written by the whole-clip path omit LIST/INFO; ensure provenance is always present in the container.
      const bytes = hasAiProvenanceTags(cachedRaw) ? cachedRaw : wavWithAiProvenance(cachedRaw, provenance);
      const parsed = parseWav(bytes, { minMs: 1 });
      const sampleRate = parsed.ok ? parsed.wav.sampleRate : FISH_PCM_DEFAULT_SAMPLE_RATE;
      const durationMs = parsed.ok ? Math.round(parsed.wav.durationMs) : 0;
      return {
        stream: singleChunkStream(bytes),
        mime: "audio/wav",
        headers,
        sampleRate,
        segmentCount,
        gapAfterMs,
        cached: true,
        done: Promise.resolve({ durationMs, completed: true }),
      };
    }

    if (input.onCacheMiss) await input.onCacheMiss();

    const abortController = new AbortController();
    const onCallerAbort = () => abortController.abort();
    if (input.signal) {
      if (input.signal.aborted) abortController.abort();
      else input.signal.addEventListener("abort", onCallerAbort, { once: true });
    }

    // Production uses WS-first live synthesis with transparent pre-first-byte HTTP fallback; unit tests may inject pcmStreamer.
    let upstream: { sampleRate: number; frames: AsyncIterable<Uint8Array> };
    try {
      const mockStreamer = runtime.pcmStreamer;
      if (mockStreamer) {
        const firstOpened = await mockStreamer({
          ref: input.ref,
          text: speechChunks[0]!.text,
          language: input.language,
          model: fishModel,
          sampleRate: FISH_PCM_DEFAULT_SAMPLE_RATE,
          signal: abortController.signal,
        });
        const mockSampleRate = firstOpened.sampleRate;
        upstream = {
          sampleRate: mockSampleRate,
          frames: {
            async *[Symbol.asyncIterator]() {
              for (let idx = 0; idx < speechChunks.length; idx += 1) {
                if (abortController.signal.aborted) return;
                if (idx > 0) {
                  const gapMs = boundaryGapMs(speechChunks[idx - 1]?.after ?? "sentence");
                  if (gapMs > 0) {
                    const gapSamples = Math.round((gapMs / 1000) * mockSampleRate);
                    if (gapSamples > 0) yield new Uint8Array(gapSamples * 2);
                  }
                }
                const opened =
                  idx === 0
                    ? firstOpened
                    : await mockStreamer({
                        ref: input.ref,
                        text: speechChunks[idx]!.text,
                        language: input.language,
                        model: fishModel,
                        sampleRate: FISH_PCM_DEFAULT_SAMPLE_RATE,
                        signal: abortController.signal,
                      });
                for await (const pcmChunk of opened.stream) {
                  if (abortController.signal.aborted) return;
                  if (pcmChunk.byteLength > 0) yield pcmChunk;
                }
              }
            },
          },
        };
      } else {
        const live = await synthesiseSpokenPcmLive({
          deps,
          ref: input.ref,
          chunks: speechChunks,
          audience: "memorial",
          model: fishModel,
          sampleRate: FISH_PCM_DEFAULT_SAMPLE_RATE,
          normalize: false,
          normalizeLoudness: false,
          ...(speed === 1 ? {} : { speed }),
          signal: abortController.signal,
        });
        upstream = { sampleRate: live.sampleRate, frames: live.stream };
      }
    } catch (err) {
      input.signal?.removeEventListener("abort", onCallerAbort);
      throw err;
    }

    const sampleRate = upstream.sampleRate;
    const header = wavStreamHeaderWithAiProvenance(sampleRate, provenance);
    const rawPrior =
      typeof input.calibratedGainDb === "number" && Number.isFinite(input.calibratedGainDb)
        ? Math.max(STREAM_INITIAL_MIN_GAIN_DB, Math.min(STREAM_INITIAL_MAX_GAIN_DB, input.calibratedGainDb))
        : readCalibratedGainDb(input.quality);
    const normaliser = new StreamingLoudnessNormaliser({
      sampleRate,
      ...(rawPrior !== undefined ? { initialGainDb: rawPrior } : {}),
    });
    const teeParts: Uint8Array[] = [];
    let pcmBytesOut = 0;
    let cleanEof = false;
    let cacheWrite: Promise<void> = Promise.resolve();
    let resolveDone!: (value: { durationMs: number; completed: boolean }) => void;
    let doneSettled = false;
    const done = new Promise<{ durationMs: number; completed: boolean }>((resolve) => {
      resolveDone = resolve;
    });
    const finishDone = (completed: boolean) => {
      if (doneSettled) return;
      doneSettled = true;
      const durationMs = Math.round((pcmBytesOut / 2 / sampleRate) * 1000);
      resolveDone({ durationMs, completed });
    };

    const generator = (async function* (): AsyncGenerator<Uint8Array, void, void> {
      try {
        teeParts.push(header);
        yield header;

        for await (const pcmChunk of upstream.frames) {
          if (abortController.signal.aborted) return;
          if (pcmChunk.byteLength === 0) continue;
          const normalised = normaliser.push(pcmChunk);
          if (normalised.byteLength > 0) {
            teeParts.push(normalised);
            pcmBytesOut += normalised.byteLength;
            yield normalised;
          }
        }

        if (abortController.signal.aborted) return;
        const tail = normaliser.flush();
        if (tail.byteLength > 0) {
          teeParts.push(tail);
          pcmBytesOut += tail.byteLength;
          yield tail;
        }
        cleanEof = true;
        // Patch RIFF/data sizes from the teed bytes and persist to cache without delaying stream close.
        const finalised = finaliseStreamedWav(concatBytes(teeParts));
        cacheWrite = cache.write(objectKey, finalised, "audio/wav").catch(() => undefined);
      } finally {
        input.signal?.removeEventListener("abort", onCallerAbort);
      }
    })();

    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const step = await generator.next();
          if (step.done) {
            controller.close();
            void cacheWrite.finally(() => finishDone(cleanEof));
            return;
          }
          controller.enqueue(step.value);
        } catch (err) {
          finishDone(false);
          controller.error(mapVoiceError(err));
        }
      },
      async cancel() {
        abortController.abort();
        input.signal?.removeEventListener("abort", onCallerAbort);
        await generator.return().catch(() => undefined);
        finishDone(false);
      },
    });

    return {
      stream,
      mime: "audio/wav",
      headers,
      sampleRate,
      segmentCount,
      gapAfterMs,
      cached: false,
      done,
    };
  } catch (e) {
    throw mapVoiceError(e);
  }
}

async function authoriseVoiceCutKey(
  tx: Tx,
  actor: ServiceActor,
  replicaId: string,
): Promise<{ replicaId: string; objectKey: string; sha256: string }> {
  const replica = await loadReplica(tx, replicaId);
  await requireAbac(tx, actor.accountId, replica.subject_id, "provision_replica", abacAudit(actor, "voice.cut_play", "replica", replica.id));
  if (replica.state !== "APPROVED" && replica.state !== "ACTIVE" && replica.state !== "SUSPENDED") {
    throw new ServiceError("conflict", "voice_not_ready");
  }
  const quality = VoiceQualitySchema.safeParse(replica.quality);
  const cut = quality.success ? quality.data.cut : null;
  if (!cut?.objectKey) throw new ServiceError("conflict", "cut_missing");
  return { replicaId: replica.id, objectKey: cut.objectKey, sha256: cut.sha256 };
}

/**
 * Same-origin proxy URL for the person's own clean minute (works under `media-src 'self' blob:`).
 * This is the person's own audio, never a synthetic voice.
 */
export async function getVoiceCutPlayback(
  actor: ServiceActor,
  input: ReplicaRefRequest,
): Promise<{ url: string; expiresInSeconds: number; disclosure: "ORIGINAL_RECORDING"; acceptToken?: string; requestId: string }> {
  const validated = ReplicaRefRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const { replicaId, sha256 } = await authoriseVoiceCutKey(tx, actor, validated.replicaId);
    const secret = playbackSecret();
    return {
      ...(secret
        ? { acceptToken: signCutToken({ replicaId, accountId: actor.accountId, cutSha: sha256, exp: Date.now() + PLAYBACK_TOKEN_TTL_MS }, secret) }
        : {}),
      url: `/api/v1/voice/replicas/${replicaId}/cut?stream=1`,
      expiresInSeconds: 60,
      disclosure: "ORIGINAL_RECORDING" as const,
      requestId,
    };
  });
}

/**
 * Fetches the authorised clean-cut WAV bytes from storage for same-origin streaming (`?stream=1`).
 * Runs actor authorisation inside a short transaction and reads S3 bytes outside the transaction.
 */
export async function readVoiceCutAudio(
  actor: ServiceActor,
  input: ReplicaRefRequest,
): Promise<{ bytes: Uint8Array; mime: "audio/wav"; disclosure: "ORIGINAL_RECORDING"; requestId: string }> {
  const validated = ReplicaRefRequestSchema.parse(input);
  const { objectKey, requestId } = await runRead(actor, async ({ requestId: reqId, tx }) => {
    const auth = await authoriseVoiceCutKey(tx, actor, validated.replicaId);
    return { objectKey: auth.objectKey, requestId: reqId };
  });
  const bytes = await readObjectBytes({ key: objectKey, maxBytes: MAX_CUT_BYTES });
  return { bytes, mime: "audio/wav", disclosure: "ORIGINAL_RECORDING", requestId };
}

/** The keeper heard the clean minute and accepts it. Records who and when. */
export async function acceptVoiceCut(
  actor: ServiceActor,
  input: AcceptVoiceCutRequest,
  opts?: ServiceOpts,
): Promise<VoiceReplicaDto & { requestId: string }> {
  return runMutation(actor, input, AcceptVoiceCutRequestSchema, opts, {
    route: "voice.cut_accept",
    auditAction: "voice.cut_accept",
    targetType: "replica",
    targetId: input.replicaId,
  }, {
    resolveWorkspaceId: (tx, v) => resolveReplicaWorkspace(tx, v.replicaId),
    body: async (tx, requestId, validated) => {
      const replica = await loadReplica(tx, validated.replicaId, true);
      await requireAbac(tx, actor.accountId, replica.subject_id, "provision_replica", abacAudit(actor, "voice.cut_accept", "replica", replica.id));
      if (replica.state !== "APPROVED" && replica.state !== "SUSPENDED" && replica.state !== "ACTIVE") {
        throw new ServiceError("conflict", "voice_not_ready");
      }
      const quality = VoiceQualitySchema.safeParse(replica.quality);
      if (!quality.success || !quality.data.cut) throw new ServiceError("conflict", "cut_missing");
      const secret = playbackSecret();
      if (!secret) throw new ServiceError("conflict", "playback_token");
      const check = checkCutToken(validated.token, secret, {
        replicaId: replica.id,
        accountId: actor.accountId,
        cutSha: quality.data.cut.sha256,
      });
      if (!check.ok) throw new ServiceError("invalid", check.reason);
      const cut = quality.data.cut.acceptedAt
        ? quality.data.cut
        : { ...quality.data.cut, acceptedBy: actor.accountId, acceptedAt: new Date().toISOString() };
      const next = VoiceQualitySchema.parse({ ...quality.data, cut });
      const updated = await tx
        .updateTable("replicas")
        .set({ quality: JSON.parse(JSON.stringify(next)) })
        .where("id", "=", replica.id)
        .returning(REPLICA_COLUMNS)
        .executeTakeFirstOrThrow();
      return { ...toReplicaDto(updated), requestId, workspaceId: replica.workspace_id };
    },
  });
}

/** The keeper played one fixed line to the end. The token must match that line. */
export async function recordPreviewEnded(
  actor: ServiceActor,
  input: PreviewEndedRequest,
  opts?: ServiceOpts,
): Promise<{ replicaId: string; previewId: VoicePreviewId; requestId: string }> {
  return runMutation(actor, input, PreviewEndedRequestSchema, opts, {
    route: "voice.preview_ended",
    auditAction: "voice.preview_ended",
    targetType: "replica",
    targetId: input.replicaId,
  }, {
    resolveWorkspaceId: (tx, v) => resolveReplicaWorkspace(tx, v.replicaId),
    body: async (tx, requestId, validated) => {
      const replica = await loadReplica(tx, validated.replicaId, true);
      await requireAbac(
        tx,
        actor.accountId,
        replica.subject_id,
        "provision_replica",
        abacAudit(actor, "voice.preview_ended", "replica", replica.id),
      );
      await assertVoiceNotWithdrawn(tx, replica.subject_id);
      if (replica.state !== "APPROVED" && replica.state !== "ACTIVE" && replica.state !== "SUSPENDED") {
        throw new ServiceError("conflict", "voice_not_ready");
      }
      const secret = playbackSecret();
      if (!secret) throw new ServiceError("conflict", "playback_token");
      const check = checkPlaybackToken(validated.token, secret, {
        replicaId: replica.id,
        previewId: validated.previewId,
        language: validated.language,
        accountId: actor.accountId,
      });
      if (!check.ok) throw new ServiceError("invalid", check.reason);
      const quality = VoiceQualitySchema.safeParse(replica.quality);
      if (!quality.success) throw new ServiceError("conflict", "voice_not_ready");
      const played = quality.data.playedLines ?? [];
      const already = played.some((line) => line.previewId === validated.previewId && line.language === validated.language);
      const playedLines = already
        ? played
        : [
            ...played,
            {
              previewId: validated.previewId,
              language: validated.language,
              accountId: actor.accountId,
              endedAt: new Date().toISOString(),
            },
          ];
      const next = VoiceQualitySchema.parse({ ...quality.data, playedLines });
      await tx
        .updateTable("replicas")
        .set({ quality: JSON.parse(JSON.stringify(next)) })
        .where("id", "=", replica.id)
        .execute();
      return { replicaId: replica.id, previewId: validated.previewId, requestId, workspaceId: replica.workspace_id };
    },
  });
}

function spokenLanguagesFor(
  language: "en" | "vi" | "multi",
  locale: string,
  transcripts: readonly (string | null)[],
): ("en" | "vi")[] {
  const keeper = language === "multi" ? null : [language];
  const spoken = spokenProbeLanguages({
    subjectLocale: locale,
    transcriptLanguages: transcripts,
    keeperLanguages: keeper,
  });
  if (spoken.length > 0) return spoken;
  return language === "vi" ? ["vi"] : ["en"];
}

function trainingTranscript(
  spans: readonly { sampleId: string; startMs: number; endMs: number }[],
  rows: readonly { id: string; duration_ms: number; transcript: string | null }[],
): string | undefined {
  if (spans.length !== 1) return undefined;
  const span = spans[0];
  if (!span) return undefined;
  const row = rows.find((item) => item.id === span.sampleId);
  if (!row?.transcript) return undefined;
  if (span.startMs > 50) return undefined;
  if (span.endMs < row.duration_ms - 50) return undefined;
  return row.transcript;
}

function toCutCandidate(
  row: { id: string; metrics: unknown; subject_speaker: string | null },
  samples: Float32Array,
  sampleRate: number,
): CutCandidate {
  const blob = row.metrics as { metrics?: SampleMetrics; verdict?: string } | null;
  return {
    id: row.id,
    sampleRate,
    snrDb: blob?.metrics?.snrDb ?? 0,
    bandLimited: isBandLimitedSampleRate(sampleRate),
    clean: referenceClean(typeof blob?.verdict === "string" ? blob.verdict : undefined, readReasons(row.metrics)),
    samples,
    speakers: readSpeakers(row.metrics),
    subjectSpeaker: row.subject_speaker ?? null,
  };
}

function readReasons(metrics: unknown): string[] {
  const reasons = (metrics as { reasons?: unknown } | null)?.reasons;
  if (!Array.isArray(reasons)) return [];
  return reasons.filter((reason): reason is string => typeof reason === "string");
}

function readSpeakers(metrics: unknown): SpeakerSpan[] | undefined {
  const rows = (metrics as { speakers?: unknown } | null)?.speakers;
  if (!Array.isArray(rows)) return undefined;
  const spans: SpeakerSpan[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const speaker = (row as { speaker?: unknown }).speaker;
    const startMs = (row as { startMs?: unknown }).startMs;
    const endMs = (row as { endMs?: unknown }).endMs;
    if (typeof speaker !== "string" || typeof startMs !== "number" || typeof endMs !== "number") continue;
    spans.push({ speaker, startMs, endMs });
  }
  return spans.length > 0 ? spans : undefined;
}

function speakerSpans(words: readonly { speaker: string | null; startMs: number; endMs: number }[]): SpeakerSpan[] | undefined {
  const spans: SpeakerSpan[] = [];
  for (const word of words) {
    if (!word.speaker) continue;
    const last = spans[spans.length - 1];
    if (last && last.speaker === word.speaker && word.startMs - last.endMs <= 500) {
      last.endMs = Math.max(last.endMs, word.endMs);
    } else {
      spans.push({ speaker: word.speaker, startMs: word.startMs, endMs: word.endMs });
    }
  }
  return spans.length > 0 ? spans : undefined;
}

function activationInput(quality: unknown) {
  const parsed = VoiceQualitySchema.safeParse(quality);
  const data = parsed.success ? parsed.data : null;
  return {
    cutAccepted: Boolean(data?.cut?.acceptedAt && data.cut.acceptedBy),
    spokenLanguages: data?.spokenLanguages ?? [],
    playedPreviewIds: (data?.playedLines ?? []).map((line) => line.previewId),
    probes: data?.probes ?? [],
    roundTripPass: data?.roundTripPass,
    speakerCriterion: data?.speakerCriterion ?? ("not_measured" as const),
  };
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

// ---------- errors ----------

function mapVoiceError(e: unknown): ServiceError {
  if (e instanceof ServiceError) return e;
  if (isVoiceError(e, "invalid_audio", "invalid_request", "wrong_language", "schema")) return new ServiceError("invalid", `voice_${(e as { code: string }).code}`);
  if (isVoiceError(e, "not_found")) return new ServiceError("not_found", "voice_not_found");
  if (isVoiceError(e)) return new ServiceError("conflict", `voice_${e.code}`);
  return new ServiceError("conflict", "voice_provider_error");
}

function rethrowService(err: unknown): never {
  if (err instanceof ServiceError) throw err;
  if (isVoiceError(err)) throw mapVoiceError(err);
  throw mapPgError(err);
}
