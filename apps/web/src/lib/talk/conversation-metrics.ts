/**
 * Conversation-quality metrics for the hands-free talk endpoint. Pure: no audio, no provider calls, no timers.
 *
 * A run pairs a scripted frame stream, with the ground truth for each frame, with the outputs the endpointer emitted
 * for it. Every metric reads only those two things, so the same code scores a unit-test script or a recorded run.
 * Definitions, scenarios and threshold justifications: docs/quality/conversation-eval.md.
 */
import { HESITANT_END_MS, SILENCE_END_MS, type EndpointOutput, type TurnEndReason } from "./endpoint";

/** Frame period the browser VAD produces (16 kHz, 512-sample frames). */
export const FRAME_MS = 32;

/** What the scripted speaker was actually doing in a frame. Ground truth, not what the VAD reports. */
export type TruthKind =
  /** The user is talking as part of an utterance. */
  | "speech"
  /** The user is hesitating: a probability in the hesitant band, with the user still mid-thought. */
  | "hesitant"
  /** Silence. */
  | "silence"
  /** A short sound that is not a turn: "mm", a cough. Never a reason to cut or interrupt. */
  | "backchannel"
  /** The user interrupting the memorial's voice. Counts as speech for end-of-turn purposes. */
  | "interrupt";

export interface ScriptedFrame {
  tMs: number;
  speechProb: number;
  truth: TruthKind;
}

export type ScenarioCategory = "turn" | "hesitation" | "barge-in" | "backchannel" | "noise" | "known-gap";

export interface ScenarioRun {
  id: string;
  category: ScenarioCategory;
  /** True when a scripted end-of-turn judge answered the endpointer's endCandidate. */
  withVerdict: boolean;
  frames: ScriptedFrame[];
  outputs: EndpointOutput[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Thresholds. Each has a short justification. The suite in apps/web/test/unit asserts them against the current code.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Median end-of-turn latency on the fallback (no verdict) path. A regression guard for the fixed windows, not a
 * naturalness target: human turn gaps sit near 200 ms, so the fallback is slow by design and the verdict path carries
 * the naturalness claim. Set to SILENCE_END_MS plus two frames of quantisation.
 */
export const EOT_P50_MAX_MS = SILENCE_END_MS + 2 * FRAME_MS;
/**
 * 95th percentile on the fallback path. Set to the longest fixed window (short or hesitant speech) plus two frames.
 * Anything above it means a window is not being respected.
 */
export const EOT_P95_MAX_MS = HESITANT_END_MS + 2 * FRAME_MS;
/**
 * Silence after the final voiced frame that counts as a late end on the fallback path: the longest fixed window plus
 * one frame. The endpointer cannot wait longer than its own window except for frame quantisation, so a late end here
 * is a defect.
 */
export const LATE_END_TARGET_MS = HESITANT_END_MS + FRAME_MS;
/**
 * Latency that counts as a late end on the verdict path. The naturalness target: the endpointer should answer a
 * finished utterance about a second after the speaker stops, with the judge's time included.
 */
export const VERDICT_LATE_END_TARGET_MS = 1000;
/**
 * Verdict-path end-of-turn latency, median. Candidate fires after CANDIDATE_MS (416 ms on the frame grid); the
 * simulated judge adds about 300 ms (SIMULATED_JUDGE_DELAY_MS in the test). 800 ms leaves headroom above that
 * and sits near the 400-700 ms median the research notes report for the best third-party cascades.
 */
export const VERDICT_EOT_P50_MAX_MS = 800;
/**
 * Verdict-path end-of-turn latency, 95th percentile. A judge slower than about 580 ms on the frame grid would break
 * this bound, so the judge budget is stated here rather than hidden.
 */
export const VERDICT_EOT_P95_MAX_MS = 1000;
/**
 * Share of turns cut before the speaker finished. Zero: the scripted suite holds every mid-thought pause that the
 * design promises to hold. Silent pauses longer than SILENCE_END_MS without a verdict are a known gap, reported
 * separately in the known-gap scenario, not averaged in here.
 */
export const FALSE_CUT_RATE_MAX = 0;
/** Share of turns whose final silence exceeds the target. Zero, as a defect bound. */
export const LATE_END_RATE_MAX = 0;
/**
 * Barge-in reaction: from the first interrupting frame to the moment the memorial's voice yields, which is the
 * bargeInDuck output (or bargeIn when no duck came first). Set at 400 ms: the duck costs BARGE_IN_DUCK_MS (250 ms)
 * plus one frame, and the margin covers VAD jitter. Confirmation (bargeIn, which stops playback) follows at
 * BARGE_IN_MS. Audio output latency is outside this module, so the 300 ms audible bar is not claimed here.
 */
export const BARGE_IN_REACTION_MAX_MS = 400;
/** Share of real interruptions (at least BARGE_IN_MS of speech) that produce a bargeIn. Every one must. */
export const BARGE_IN_DETECTED_MIN = 1;
/**
 * Share of backchannels ("mm", 150-250 ms) that neither interrupt the memorial's voice nor start a turn. Every one
 * must: a backchannel that cuts in stops the agent mid-sentence. FD-Bench defines a backchannel as under 1 s with
 * fewer than two words, so these are backchannels by the benchmark's own definition.
 */
export const BACKCHANNEL_IGNORED_MIN = 1;
/** Share of noise (cough, 64 ms "mm") that starts a turn. Zero: a turn started by noise sends junk to transcription. */
export const NOISE_FALSE_START_MAX = 0;
/**
 * The longest hesitant pause the hesitation check must survive. 400 ms under HESITANT_END_MS, which covers frame
 * jitter and a short VAD dropout, so a pause this long that the speaker resumes from does not end the turn.
 */
export const HESITANT_TOLERANCE_MS = 2400;
/** Share of hesitation runs whose turn survives the hesitant pause and then ends at the real end. Every one must. */
export const HESITATION_SURVIVAL_MIN = 1;
/** Pauses over this are reported as "slow" for information only. Not a threshold. */
export const INFORMATIONAL_SLOW_END_MS = 2000;

// ---------------------------------------------------------------------------------------------------------------------
// Per-run measurements
// ---------------------------------------------------------------------------------------------------------------------

type TurnEnded = Extract<EndpointOutput, { type: "turnEnded" }>;

/** Categories that carry a user utterance and so have a final voiced frame. */
const UTTERANCE_CATEGORIES: ReadonlySet<ScenarioCategory> = new Set(["turn", "hesitation", "barge-in", "known-gap"]);

/** The last frame of the scripted utterance (speech or interrupt). Undefined for runs with no utterance. */
export function finalSpeechMs(run: ScenarioRun): number | undefined {
  let last: number | undefined;
  for (const f of run.frames) {
    if (f.truth === "speech" || f.truth === "interrupt") last = f.tMs;
  }
  return last;
}

function turnEnds(run: ScenarioRun): TurnEnded[] {
  return run.outputs.filter((o): o is TurnEnded => o.type === "turnEnded");
}

/** The turnEnded that closes the scripted utterance: its last voiced frame is the final speech frame. */
export function finalTurnEnd(run: ScenarioRun): TurnEnded | undefined {
  const final = finalSpeechMs(run);
  if (final === undefined) return undefined;
  return turnEnds(run).find((e) => e.endMs === final);
}

/** End-of-turn latency for the final turn: from the last voiced frame to the turnEnded output. */
export function eotLatencyMs(run: ScenarioRun): number | undefined {
  const end = finalTurnEnd(run);
  return end ? end.tMs - end.endMs : undefined;
}

/** Turns ended while the speaker still had more to say. */
export function falseCutCount(run: ScenarioRun): number {
  const final = finalSpeechMs(run);
  if (final === undefined) return 0;
  return turnEnds(run).filter((e) => e.endMs < final).length;
}

/**
 * Reaction from the first interrupting frame to the voice yielding (duck, else bargeIn). Undefined when the
 * interruption was never confirmed: a duck that is cleared is a missed barge-in, not a fast one.
 */
export function bargeInReactionMs(run: ScenarioRun): number | undefined {
  const onset = run.frames.find((f) => f.truth === "interrupt")?.tMs;
  const barge = run.outputs.find((o) => o.type === "bargeIn");
  if (onset === undefined || barge === undefined) return undefined;
  const duck = run.outputs.find((o) => o.type === "bargeInDuck" && o.tMs <= barge.tMs);
  return (duck ?? barge).tMs - onset;
}

/** A backchannel is ignored when it neither interrupts nor starts a turn. */
export function backchannelIgnored(run: ScenarioRun): boolean {
  return !run.outputs.some((o) => o.type === "bargeIn" || o.type === "speechStart");
}

/** Noise is a false start when it starts a turn. */
export function noiseFalseStart(run: ScenarioRun): boolean {
  return run.outputs.some((o) => o.type === "speechStart");
}

/** A hesitation run survives when no turn was cut early and the real end still closed the turn. */
export function hesitationSurvived(run: ScenarioRun): boolean {
  return falseCutCount(run) === 0 && finalTurnEnd(run) !== undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Aggregates
// ---------------------------------------------------------------------------------------------------------------------

/** Nearest-rank percentile. NaN for an empty list, so an empty suite fails a threshold instead of passing it. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? Number.NaN;
}

export interface ConversationMetrics {
  /** Runs that carry a user utterance (turn, hesitation, barge-in, known-gap). */
  utteranceRuns: number;
  eot: { n: number; p50Ms: number; p95Ms: number; maxMs: number };
  /** Share of utterance runs with at least one early cut. */
  falseCutRate: number;
  /** Share of utterance runs whose final latency exceeds the target passed to summariseRuns. */
  lateEndRate: number;
  /** Informational: share of utterance runs whose final latency exceeds INFORMATIONAL_SLOW_END_MS. */
  slowEndRate: number;
  bargeIn: { runs: number; detected: number; detectedRate: number; reactionP50Ms: number; reactionMaxMs: number };
  backchannel: { runs: number; ignoredRate: number };
  noise: { runs: number; falseStartRate: number };
  hesitation: { runs: number; survivedRate: number };
}

function rate(hits: number, total: number): number {
  return total === 0 ? Number.NaN : hits / total;
}

/**
 * Summarises a set of runs. The caller chooses the set (for example, the fallback suite or the verdict suite) and the
 * late-end target that goes with it. NaN means the set had no runs for that metric.
 */
export function summariseRuns(runs: readonly ScenarioRun[], lateEndTargetMs: number): ConversationMetrics {
  const utterance = runs.filter((r) => UTTERANCE_CATEGORIES.has(r.category));
  const latencies = utterance.map(eotLatencyMs).filter((v): v is number => v !== undefined);

  const bargeRuns = runs.filter((r) => r.category === "barge-in");
  const reactions = bargeRuns.map(bargeInReactionMs).filter((v): v is number => v !== undefined);

  const backchannels = runs.filter((r) => r.category === "backchannel");
  const noise = runs.filter((r) => r.category === "noise");
  const hesitations = runs.filter((r) => r.category === "hesitation");

  const withLatency = utterance.filter((r) => finalSpeechMs(r) !== undefined);
  const lateEnds = withLatency.filter((r) => {
    const latency = eotLatencyMs(r);
    return latency === undefined || latency > lateEndTargetMs;
  }).length;
  const slowEnds = withLatency.filter((r) => {
    const latency = eotLatencyMs(r);
    return latency === undefined || latency > INFORMATIONAL_SLOW_END_MS;
  }).length;

  return {
    utteranceRuns: utterance.length,
    eot: {
      n: latencies.length,
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
      maxMs: latencies.length === 0 ? Number.NaN : Math.max(...latencies),
    },
    falseCutRate: rate(utterance.filter((r) => falseCutCount(r) > 0).length, utterance.length),
    lateEndRate: rate(lateEnds, withLatency.length),
    slowEndRate: rate(slowEnds, withLatency.length),
    bargeIn: {
      runs: bargeRuns.length,
      detected: reactions.length,
      detectedRate: rate(reactions.length, bargeRuns.length),
      reactionP50Ms: percentile(reactions, 50),
      reactionMaxMs: reactions.length === 0 ? Number.NaN : Math.max(...reactions),
    },
    backchannel: {
      runs: backchannels.length,
      ignoredRate: rate(backchannels.filter(backchannelIgnored).length, backchannels.length),
    },
    noise: {
      runs: noise.length,
      falseStartRate: rate(noise.filter(noiseFalseStart).length, noise.length),
    },
    hesitation: {
      runs: hesitations.length,
      survivedRate: rate(hesitations.filter(hesitationSurvived).length, hesitations.length),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Runtime voice-loop telemetry tracker (Invariant 7: strictly metadata-only — zero text, transcripts, prompts or audio)
// ---------------------------------------------------------------------------------------------------------------------

/** Supported voice playback transport modes recorded in voice-loop telemetry. */
export const VOICE_TRANSPORT_MODES = ["pcm_stream", "blob_fallback", "ws_live"] as const;
export type VoiceTransportMode = (typeof VOICE_TRANSPORT_MODES)[number];

/** Closed locale allowlist so arbitrary strings can never enter telemetry snapshots. */
export const TELEMETRY_LOCALES = ["en", "vi"] as const;
export type TelemetryLocale = (typeof TELEMETRY_LOCALES)[number];

/** Maximum per-turn telemetry records retained in memory to keep long sessions bounded. */
export const MAX_TELEMETRY_TURNS = 100;
/** Maximum barge-in stop latency samples retained in memory. */
export const MAX_TELEMETRY_EVENTS = 200;

const VALID_TRANSPORTS: ReadonlySet<string> = new Set(VOICE_TRANSPORT_MODES);
const VALID_LOCALES: ReadonlySet<string> = new Set(TELEMETRY_LOCALES);
const VALID_END_REASONS: ReadonlySet<string> = new Set<TurnEndReason>([
  "silence",
  "max_length",
  "model",
  "incomplete_window",
  "backchannel",
]);

export interface LatencyDistribution {
  n: number;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

export interface TurnTtfaStages {
  speechEndToSttCommitMs?: number;
  sttCommitToFirstLineSseMs?: number;
  firstLineSseToFirstAudioMs?: number;
  ttfaMs?: number;
}

export interface TurnTelemetryInput {
  locale?: TelemetryLocale;
  speechEndMs: number;
  sttCommitMs?: number;
  firstLineSseMs?: number;
  firstAudioMs?: number;
  prefetchDispatched?: boolean;
  prefetchHit?: boolean;
  transport?: VoiceTransportMode;
  endReason?: TurnEndReason;
  provenanceVerified?: boolean;
}

export interface TurnTelemetryRecord {
  turnIndex: number;
  locale?: TelemetryLocale;
  speechEndMs: number;
  sttCommitMs?: number;
  firstLineSseMs?: number;
  firstAudioMs?: number;
  stages: TurnTtfaStages;
  prefetchDispatched?: boolean;
  prefetchHit?: boolean;
  transport?: VoiceTransportMode;
  endReason?: TurnEndReason;
  provenanceVerified?: boolean;
}

export interface ConversationTelemetrySnapshot {
  schemaVersion: 1;
  turnCount: number;
  turns: TurnTelemetryRecord[];
  ttfa: {
    speechEndToSttCommit: LatencyDistribution;
    sttCommitToFirstLineSse: LatencyDistribution;
    firstLineSseToFirstAudio: LatencyDistribution;
    endToEnd: LatencyDistribution;
  };
  prefetch: {
    dispatchedCount: number;
    hitCount: number;
    missCount: number;
    abortedCount: number;
    hitRate: number | null;
  };
  transport: Record<VoiceTransportMode, number>;
  bargeIn: {
    decisiveCount: number;
    stopLatency: LatencyDistribution;
    backchannelHoldCount: number;
    backchannelResumeCount: number;
    falseBargeInSuppressedCount: number;
    echoGraceSuppressedCount: number;
    ambientNoiseSuppressedCount: number;
  };
  provenance: {
    verifiedCount: number;
    rejectedCount: number;
  };
  /** Client-side only for now: not in the metrics payload, because the Mongo validator rejects unknown fields. */
  turnTaking: {
    /** Resumed speech joined to a question whose answer had not been heard (continuation.ts). */
    continuationMergeCount: number;
    /** Turns whose answer plan was made during the listener's pause and reused (C-G14). */
    speculativePlanHitCount: number;
  };
}

interface InternalTurnEntry {
  turnIndex: number;
  locale?: TelemetryLocale;
  speechEndMs: number;
  sttCommitMs?: number;
  firstLineSseMs?: number;
  firstAudioMs?: number;
  prefetchDispatched?: boolean;
  prefetchHit?: boolean;
  transport?: VoiceTransportMode;
  endReason?: TurnEndReason;
  provenanceVerified?: boolean;
  countedPrefetchDispatch: boolean;
  countedPrefetchOutcome: boolean;
  countedTransport?: VoiceTransportMode;
  countedProvenanceVerified: boolean;
}

function roundMs(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function finiteNonNegative(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return roundMs(value);
}

function nonNegativeDelta(from: number | undefined, to: number | undefined): number | undefined {
  if (from === undefined || to === undefined || to < from) return undefined;
  return roundMs(to - from);
}

function sanitiseLocale(value: unknown): TelemetryLocale | undefined {
  return typeof value === "string" && VALID_LOCALES.has(value) ? (value as TelemetryLocale) : undefined;
}

function sanitiseTransport(value: unknown): VoiceTransportMode | undefined {
  return typeof value === "string" && VALID_TRANSPORTS.has(value) ? (value as VoiceTransportMode) : undefined;
}

function sanitiseEndReason(value: unknown): TurnEndReason | undefined {
  return typeof value === "string" && VALID_END_REASONS.has(value) ? (value as TurnEndReason) : undefined;
}

function sanitiseBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function summariseDistribution(values: readonly number[]): LatencyDistribution {
  if (values.length === 0) {
    return { n: 0, p50Ms: null, p95Ms: null, maxMs: null };
  }
  return {
    n: values.length,
    p50Ms: roundMs(percentile(values, 50)),
    p95Ms: roundMs(percentile(values, 95)),
    maxMs: roundMs(Math.max(...values)),
  };
}

function buildStages(entry: InternalTurnEntry): TurnTtfaStages {
  const stages: TurnTtfaStages = {};
  const speechToStt = nonNegativeDelta(entry.speechEndMs, entry.sttCommitMs);
  if (speechToStt !== undefined) stages.speechEndToSttCommitMs = speechToStt;

  const sttToSse = nonNegativeDelta(entry.sttCommitMs, entry.firstLineSseMs);
  if (sttToSse !== undefined) stages.sttCommitToFirstLineSseMs = sttToSse;

  const sseToAudio = nonNegativeDelta(entry.firstLineSseMs, entry.firstAudioMs);
  if (sseToAudio !== undefined) stages.firstLineSseToFirstAudioMs = sseToAudio;

  const endToEnd = nonNegativeDelta(entry.speechEndMs, entry.firstAudioMs);
  if (endToEnd !== undefined) stages.ttfaMs = endToEnd;

  return stages;
}

/**
 * Explicitly projects only allowlisted numeric, boolean and closed-enum metadata fields so no subject content,
 * transcript, prompt or audio payload can ever leak into telemetry snapshots (Invariant 7).
 */
function projectTurnRecord(entry: InternalTurnEntry): TurnTelemetryRecord {
  const record: TurnTelemetryRecord = {
    turnIndex: entry.turnIndex,
    speechEndMs: entry.speechEndMs,
    stages: buildStages(entry),
  };
  if (entry.locale !== undefined) record.locale = entry.locale;
  if (entry.sttCommitMs !== undefined) record.sttCommitMs = entry.sttCommitMs;
  if (entry.firstLineSseMs !== undefined) record.firstLineSseMs = entry.firstLineSseMs;
  if (entry.firstAudioMs !== undefined) record.firstAudioMs = entry.firstAudioMs;
  if (entry.prefetchDispatched !== undefined) record.prefetchDispatched = entry.prefetchDispatched;
  if (entry.prefetchHit !== undefined) record.prefetchHit = entry.prefetchHit;
  if (entry.transport !== undefined) record.transport = entry.transport;
  if (entry.endReason !== undefined) record.endReason = entry.endReason;
  if (entry.provenanceVerified !== undefined) record.provenanceVerified = entry.provenanceVerified;
  return record;
}

/**
 * Metadata-only conversational voice-loop KPI tracker.
 *
 * Records end-to-end TTFA stage timestamps (`speechEndMs -> sttCommitMs -> firstLineSseMs -> firstAudioMs`),
 * speculative prefetch dispatches/hits/aborts, audio transport mode (`pcm_stream` | `blob_fallback` | `ws_live`),
 * backchannel hold/resume counts, decisive barge-in stop latency (`bargeInStopMs`), acoustic/echo-grace suppression
 * counts, and ADR 0007 provenance verification/rejection counts.
 *
 * Strictly forbids text, transcripts, prompts, keys or audio data from entering internal state or snapshots.
 */
export class ConversationMetricsTracker {
  private nextTurnIndex = 1;
  private totalTurnCount = 0;
  private turns: InternalTurnEntry[] = [];

  private prefetchDispatchedCount = 0;
  private prefetchHitCount = 0;
  private prefetchMissCount = 0;
  private prefetchAbortedCount = 0;

  private transportCounts: Record<VoiceTransportMode, number> = {
    pcm_stream: 0,
    blob_fallback: 0,
    ws_live: 0,
  };

  private bargeInStopLatenciesMs: number[] = [];
  private backchannelHoldCount = 0;
  private backchannelResumeCount = 0;
  private falseBargeInSuppressedCount = 0;
  private continuationMergeCount = 0;
  private speculativePlanHitCount = 0;
  private echoGraceSuppressedCount = 0;
  private ambientNoiseSuppressedCount = 0;

  private provenanceVerifiedCount = 0;
  private provenanceRejectedCount = 0;

  /** Starts tracking a spoken turn and returns its monotonic 1-based numeric turn index. */
  beginTurn(input: TurnTelemetryInput): number {
    const entry = this.createEntry(input);
    return entry.turnIndex;
  }

  /** Records a complete or partial turn in one call and returns a sanitised snapshot of that turn. */
  recordTurn(input: TurnTelemetryInput): TurnTelemetryRecord {
    const entry = this.createEntry(input);
    return projectTurnRecord(entry);
  }

  markSttCommit(turnIndex: number, sttCommitMs: number): void {
    const entry = this.findTurn(turnIndex);
    const ts = finiteNonNegative(sttCommitMs);
    if (!entry || ts === undefined) return;
    entry.sttCommitMs = ts;
  }

  markFirstLineSse(turnIndex: number, firstLineSseMs: number): void {
    const entry = this.findTurn(turnIndex);
    const ts = finiteNonNegative(firstLineSseMs);
    if (!entry || ts === undefined) return;
    entry.firstLineSseMs = ts;
  }

  markFirstAudio(
    turnIndex: number,
    firstAudioMs: number,
    options?: { transport?: VoiceTransportMode; provenanceVerified?: boolean },
  ): void {
    const entry = this.findTurn(turnIndex);
    const ts = finiteNonNegative(firstAudioMs);
    if (!entry || ts === undefined) return;
    entry.firstAudioMs = ts;

    if (options) {
      const transport = sanitiseTransport(options.transport);
      if (transport !== undefined) {
        this.applyTransport(entry, transport);
      }
      const verified = sanitiseBoolean(options.provenanceVerified);
      if (verified !== undefined) {
        this.applyProvenanceVerified(entry, verified);
      }
    }
  }

  markPrefetch(turnIndex: number, status: { dispatched?: boolean; hit?: boolean }): void {
    const entry = this.findTurn(turnIndex);
    if (!entry) return;
    const dispatched = sanitiseBoolean(status.dispatched);
    if (dispatched !== undefined) {
      this.applyPrefetchDispatched(entry, dispatched);
    }
    const hit = sanitiseBoolean(status.hit);
    if (hit !== undefined) {
      this.applyPrefetchHit(entry, hit);
    }
  }

  /** Records that a speculative `POST /prefetch` request was dispatched. */
  recordPrefetchDispatch(turnIndex?: number): void {
    if (turnIndex !== undefined) {
      const entry = this.findTurn(turnIndex);
      if (entry) {
        this.applyPrefetchDispatched(entry, true);
        return;
      }
    }
    this.prefetchDispatchedCount += 1;
  }

  /** Records that an in-flight speculative prefetch was aborted (superseded, submitted, or cancelled). */
  recordPrefetchAbort(): void {
    this.prefetchAbortedCount += 1;
  }

  /** Records whether a speculative prefetch hit or missed on turn submission. */
  recordPrefetchOutcome(hit: boolean, turnIndex?: number): void {
    const safeHit = sanitiseBoolean(hit);
    if (safeHit === undefined) return;
    if (turnIndex !== undefined) {
      const entry = this.findTurn(turnIndex);
      if (entry) {
        this.applyPrefetchHit(entry, safeHit);
        return;
      }
    }
    if (safeHit) {
      this.prefetchHitCount += 1;
    } else {
      this.prefetchMissCount += 1;
    }
  }

  /** Records a backchannel soft-duck / hold event while the memorial voice is playing. */
  recordBackchannelHold(): void {
    this.backchannelHoldCount += 1;
  }

  /** Records a clean playback resume after a confirmed backchannel or non-speech hold. */
  recordBackchannelResume(): void {
    this.backchannelResumeCount += 1;
  }

  /** Records a confirmed decisive barge-in and the measured stop latency (`bargeInStopMs`). */
  recordDecisiveBargeIn(bargeInStopMs: number): void {
    const ms = finiteNonNegative(bargeInStopMs);
    if (ms === undefined) return;
    this.bargeInStopLatenciesMs.push(ms);
    if (this.bargeInStopLatenciesMs.length > MAX_TELEMETRY_EVENTS) {
      this.bargeInStopLatenciesMs.shift();
    }
  }

  /** Records resumed speech joined to the open question instead of replacing it. */
  recordContinuationMerge(): void {
    this.continuationMergeCount += 1;
  }

  /** Records a turn whose answer plan was made during the listener's pause and reused (C-G14). */
  recordSpeculativePlanHit(): void {
    this.speculativePlanHitCount += 1;
  }

  /** Records a false barge-in suppressed by acoustic gating or non-speech/backchannel checks. */
  recordFalseBargeInSuppressed(): void {
    this.falseBargeInSuppressedCount += 1;
  }

  /** Records a voiced frame or burst suppressed during the post-playback echo-grace window. */
  recordEchoGraceSuppressed(): void {
    this.echoGraceSuppressedCount += 1;
  }

  /** Records idle ambient noise below `ONSET_RMS_FLOOR` suppressed before starting a turn. */
  recordAmbientNoiseSuppressed(): void {
    this.ambientNoiseSuppressedCount += 1;
  }

  /** Records a streaming audio payload rejected fail-closed due to missing ADR 0007 provenance. */
  recordProvenanceRejected(): void {
    this.provenanceRejectedCount += 1;
  }

  /** Returns a JSON-safe, strictly metadata-only telemetry snapshot with zero free-form text fields. */
  snapshot(): ConversationTelemetrySnapshot {
    const turns = this.turns.map(projectTurnRecord);

    const speechToStt: number[] = [];
    const sttToSse: number[] = [];
    const sseToAudio: number[] = [];
    const endToEnd: number[] = [];

    for (const turn of turns) {
      if (turn.stages.speechEndToSttCommitMs !== undefined) speechToStt.push(turn.stages.speechEndToSttCommitMs);
      if (turn.stages.sttCommitToFirstLineSseMs !== undefined) sttToSse.push(turn.stages.sttCommitToFirstLineSseMs);
      if (turn.stages.firstLineSseToFirstAudioMs !== undefined) sseToAudio.push(turn.stages.firstLineSseToFirstAudioMs);
      if (turn.stages.ttfaMs !== undefined) endToEnd.push(turn.stages.ttfaMs);
    }

    const totalPrefetchOutcomes = this.prefetchHitCount + this.prefetchMissCount;
    const hitRate = totalPrefetchOutcomes === 0 ? null : roundMs(this.prefetchHitCount / totalPrefetchOutcomes);

    return {
      schemaVersion: 1,
      turnCount: this.totalTurnCount,
      turns,
      ttfa: {
        speechEndToSttCommit: summariseDistribution(speechToStt),
        sttCommitToFirstLineSse: summariseDistribution(sttToSse),
        firstLineSseToFirstAudio: summariseDistribution(sseToAudio),
        endToEnd: summariseDistribution(endToEnd),
      },
      prefetch: {
        dispatchedCount: this.prefetchDispatchedCount,
        hitCount: this.prefetchHitCount,
        missCount: this.prefetchMissCount,
        abortedCount: this.prefetchAbortedCount,
        hitRate,
      },
      transport: {
        pcm_stream: this.transportCounts.pcm_stream,
        blob_fallback: this.transportCounts.blob_fallback,
        ws_live: this.transportCounts.ws_live,
      },
      bargeIn: {
        decisiveCount: this.bargeInStopLatenciesMs.length,
        stopLatency: summariseDistribution(this.bargeInStopLatenciesMs),
        backchannelHoldCount: this.backchannelHoldCount,
        backchannelResumeCount: this.backchannelResumeCount,
        falseBargeInSuppressedCount: this.falseBargeInSuppressedCount,
        echoGraceSuppressedCount: this.echoGraceSuppressedCount,
        ambientNoiseSuppressedCount: this.ambientNoiseSuppressedCount,
      },
      provenance: {
        verifiedCount: this.provenanceVerifiedCount,
        rejectedCount: this.provenanceRejectedCount,
      },
      turnTaking: {
        continuationMergeCount: this.continuationMergeCount,
        speculativePlanHitCount: this.speculativePlanHitCount,
      },
    };
  }

  /** Clears all recorded turns and counters for a fresh session. */
  reset(): void {
    this.nextTurnIndex = 1;
    this.totalTurnCount = 0;
    this.turns = [];
    this.prefetchDispatchedCount = 0;
    this.prefetchHitCount = 0;
    this.prefetchMissCount = 0;
    this.prefetchAbortedCount = 0;
    this.transportCounts = {
      pcm_stream: 0,
      blob_fallback: 0,
      ws_live: 0,
    };
    this.bargeInStopLatenciesMs = [];
    this.backchannelHoldCount = 0;
    this.backchannelResumeCount = 0;
    this.falseBargeInSuppressedCount = 0;
    this.continuationMergeCount = 0;
    this.speculativePlanHitCount = 0;
    this.echoGraceSuppressedCount = 0;
    this.ambientNoiseSuppressedCount = 0;
    this.provenanceVerifiedCount = 0;
    this.provenanceRejectedCount = 0;
  }

  private createEntry(input: TurnTelemetryInput): InternalTurnEntry {
    const entry: InternalTurnEntry = {
      turnIndex: this.nextTurnIndex,
      speechEndMs: finiteNonNegative(input.speechEndMs) ?? 0,
      countedPrefetchDispatch: false,
      countedPrefetchOutcome: false,
      countedProvenanceVerified: false,
    };
    this.nextTurnIndex += 1;
    this.totalTurnCount += 1;

    const locale = sanitiseLocale(input.locale);
    if (locale !== undefined) entry.locale = locale;

    const sttCommitMs = finiteNonNegative(input.sttCommitMs);
    if (sttCommitMs !== undefined) entry.sttCommitMs = sttCommitMs;

    const firstLineSseMs = finiteNonNegative(input.firstLineSseMs);
    if (firstLineSseMs !== undefined) entry.firstLineSseMs = firstLineSseMs;

    const firstAudioMs = finiteNonNegative(input.firstAudioMs);
    if (firstAudioMs !== undefined) entry.firstAudioMs = firstAudioMs;

    const endReason = sanitiseEndReason(input.endReason);
    if (endReason !== undefined) entry.endReason = endReason;

    const prefetchDispatched = sanitiseBoolean(input.prefetchDispatched);
    if (prefetchDispatched !== undefined) {
      this.applyPrefetchDispatched(entry, prefetchDispatched);
    }

    const prefetchHit = sanitiseBoolean(input.prefetchHit);
    if (prefetchHit !== undefined) {
      this.applyPrefetchHit(entry, prefetchHit);
    }

    const transport = sanitiseTransport(input.transport);
    if (transport !== undefined) {
      this.applyTransport(entry, transport);
    }

    const provenanceVerified = sanitiseBoolean(input.provenanceVerified);
    if (provenanceVerified !== undefined) {
      this.applyProvenanceVerified(entry, provenanceVerified);
    }

    this.turns.push(entry);
    if (this.turns.length > MAX_TELEMETRY_TURNS) {
      this.turns.shift();
    }
    return entry;
  }

  private findTurn(turnIndex: number): InternalTurnEntry | undefined {
    return this.turns.find((turn) => turn.turnIndex === turnIndex);
  }

  private applyPrefetchDispatched(entry: InternalTurnEntry, dispatched: boolean): void {
    entry.prefetchDispatched = dispatched;
    if (dispatched && !entry.countedPrefetchDispatch) {
      this.prefetchDispatchedCount += 1;
      entry.countedPrefetchDispatch = true;
    }
  }

  private applyPrefetchHit(entry: InternalTurnEntry, hit: boolean): void {
    if (entry.countedPrefetchOutcome) {
      if (entry.prefetchHit === hit) return;
      if (entry.prefetchHit === true) {
        this.prefetchHitCount = Math.max(0, this.prefetchHitCount - 1);
      } else if (entry.prefetchHit === false) {
        this.prefetchMissCount = Math.max(0, this.prefetchMissCount - 1);
      }
    }
    entry.prefetchHit = hit;
    entry.countedPrefetchOutcome = true;
    if (hit) {
      this.prefetchHitCount += 1;
    } else {
      this.prefetchMissCount += 1;
    }
  }

  private applyTransport(entry: InternalTurnEntry, transport: VoiceTransportMode): void {
    if (entry.countedTransport === transport) return;
    if (entry.countedTransport !== undefined) {
      this.transportCounts[entry.countedTransport] = Math.max(0, this.transportCounts[entry.countedTransport] - 1);
    }
    entry.transport = transport;
    entry.countedTransport = transport;
    this.transportCounts[transport] += 1;
  }

  private applyProvenanceVerified(entry: InternalTurnEntry, verified: boolean): void {
    entry.provenanceVerified = verified;
    if (verified && !entry.countedProvenanceVerified) {
      this.provenanceVerifiedCount += 1;
      entry.countedProvenanceVerified = true;
    }
  }
}

export function createConversationMetricsTracker(): ConversationMetricsTracker {
  return new ConversationMetricsTracker();
}

/**
 * First-audio budget (owner decision, 2026-12-07: adopt as a measurement target only, no code change to meet it yet).
 * Applies to the end-to-end `speech end -> first audible sample` distribution in the metrics snapshot.
 * PROPOSAL from the v2 dossier, not a sourced human figure. Verdict is "no_data" until a distribution exists.
 */
export const FIRST_AUDIO_P50_BUDGET_MS = 1200;
export const FIRST_AUDIO_P95_BUDGET_MS = 2000;

export type BudgetVerdict = "pass" | "fail" | "no_data";

export function firstAudioBudget(input: { p50Ms: number | null; p95Ms: number | null }): {
  p50: BudgetVerdict;
  p95: BudgetVerdict;
} {
  const verdict = (value: number | null, budget: number): BudgetVerdict => {
    if (value === null || !Number.isFinite(value)) return "no_data";
    return value <= budget ? "pass" : "fail";
  };
  return {
    p50: verdict(input.p50Ms, FIRST_AUDIO_P50_BUDGET_MS),
    p95: verdict(input.p95Ms, FIRST_AUDIO_P95_BUDGET_MS),
  };
}
