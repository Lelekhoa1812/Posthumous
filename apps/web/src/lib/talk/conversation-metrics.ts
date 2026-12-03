/**
 * Conversation-quality metrics for the hands-free talk endpoint. Pure: no audio, no provider calls, no timers.
 *
 * A run pairs a scripted frame stream, with the ground truth for each frame, with the outputs the endpointer emitted
 * for it. Every metric reads only those two things, so the same code scores a unit-test script or a recorded run.
 * Definitions, scenarios and threshold justifications: docs/quality/conversation-eval.md.
 */
import { HESITANT_END_MS, SILENCE_END_MS, type EndpointOutput } from "./endpoint";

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
