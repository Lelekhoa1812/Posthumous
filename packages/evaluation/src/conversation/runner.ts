/**
 * Pure offline turn-taking runner, bilingual backchannel classifier, gate scorer
 * and report writer for Wave 4C conversation evaluation cassettes (E1 + E5).
 *
 * No network, no live API keys, no timers, no DOM. Reports contain scenario IDs,
 * categories, booleans and numeric metrics only — never transcripts or personal
 * data (Invariant 7).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONVERSATION_CASSETTES,
  CONVERSATION_DATASET_ID,
  CONVERSATION_DATASET_VERSION,
} from "./cassettes";
import {
  BARGE_IN_DUCK_MS,
  BARGE_IN_GAP_FRAMES,
  BARGE_IN_GRACE_MS,
  BARGE_IN_MS,
  BARGE_IN_RMS_FLOOR,
  BLIP_FRAMES,
  BLIP_MS,
  CANDIDATE_MS,
  CONVERSATION_GATE_THRESHOLDS,
  DEFAULT_PLAYBACK_STOP_LATENCY_MS,
  HESITANT_END_MS,
  HESITATION_FRAMES,
  HOLD_MAX_MS,
  HOVER_PROB,
  INCOMPLETE_END_MS,
  MAX_UTTERANCE_MS,
  ONSET_MS,
  ONSET_RMS_FLOOR,
  SHORT_UTTERANCE_MS,
  SILENCE_END_MS,
  SPEECH_PROB,
  type CassetteCategory,
  type ConversationCassette,
  type ConversationFailure,
  type ConversationGateResult,
  type ConversationLanguage,
  type ConversationMetrics,
  type ConversationReport,
  type EndpointEvent,
  type EndpointOutput,
  type EndpointState,
  type PlaybackOutcome,
  type RateSummary,
  type ScenarioOutcome,
  type TurnEndReason,
  type TurnTakingPolicy,
} from "./types";

// -----------------------------------------------------------------------------
// Bilingual EN/VI backchannel & interruption classifier
// Mirrors `apps/web/src/lib/talk/false-barge-in.ts`.
// -----------------------------------------------------------------------------

const STOP_OR_QUESTION_TOKENS = new Set([
  "stop",
  "wait",
  "hold",
  "no",
  "what",
  "why",
  "who",
  "when",
  "where",
  "how",
  "dừng",
  "khoan",
  "đợi",
  "không",
  "sao",
  "gì",
  "ai",
  "đâu",
]);

const EN_SINGLE = new Set([
  "yeah",
  "yes",
  "yep",
  "yup",
  "uh-huh",
  "uh",
  "uhm",
  "um",
  "mm",
  "mmm",
  "mm-hm",
  "mm-hmm",
  "mhm",
  "hmm",
  "hm",
  "right",
  "okay",
  "ok",
  "sure",
  "oh",
  "ah",
  "wow",
  "really",
  "true",
  "nice",
  "cool",
]);

const EN_PHRASES = new Set(["i see", "got it", "uh huh", "mm hm", "mm hmm"]);

const VI_SINGLE = new Set(["ừ", "ừm", "ừh", "ờ", "dạ", "vâng", "ạ", "à", "ồ", "ôi"]);

const VI_PHRASES = new Set(["đúng rồi", "vậy à", "thế à", "hay quá", "trời ơi"]);

function stripNonSpeechEvents(text: string): string {
  return text.normalize("NFC").replace(/\([^)]*\)|\[[^\]]*\]/gu, " ");
}

function tokeniseTranscript(withoutEvents: string): string[] {
  return withoutEvents
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'-]+/gu, " ")
    .split(/\s+/u)
    .map((token) => token.replace(/^['-]+|['-]+$/gu, ""))
    .filter((token) => token.length > 0);
}

function hasStopOrQuestionToken(tokens: readonly string[]): boolean {
  for (const token of tokens) {
    if (STOP_OR_QUESTION_TOKENS.has(token)) return true;
    for (const part of token.split(/['-]+/u)) {
      if (STOP_OR_QUESTION_TOKENS.has(part)) return true;
    }
  }
  return false;
}

function countNonBackchannelWords(tokens: readonly string[], locale?: ConversationLanguage): number {
  const isPhrase = (pair: string): boolean =>
    locale === "vi" ? VI_PHRASES.has(pair) || EN_PHRASES.has(pair) : EN_PHRASES.has(pair) || VI_PHRASES.has(pair);
  const isSingle = (token: string): boolean =>
    locale === "vi" ? VI_SINGLE.has(token) || EN_SINGLE.has(token) : EN_SINGLE.has(token) || VI_SINGLE.has(token);

  let contentWords = 0;
  let index = 0;
  while (index < tokens.length) {
    if (index + 1 < tokens.length && isPhrase(`${tokens[index]} ${tokens[index + 1]}`)) {
      index += 2;
      continue;
    }
    if (isSingle(tokens[index]!)) {
      index += 1;
      continue;
    }
    contentWords += 1;
    index += 1;
  }
  return contentWords;
}

function matchesEnBackchannel(tokens: readonly string[]): boolean {
  if (tokens.length === 0 || tokens.length > 2) return false;
  if (tokens.length === 2 && EN_PHRASES.has(`${tokens[0]} ${tokens[1]}`)) return true;
  return tokens.every((token) => EN_SINGLE.has(token));
}

function matchesViBackchannel(tokens: readonly string[]): boolean {
  if (tokens.length === 0 || tokens.length > 3) return false;
  function walk(index: number): boolean {
    if (index === tokens.length) return true;
    if (index + 2 <= tokens.length && VI_PHRASES.has(`${tokens[index]} ${tokens[index + 1]}`) && walk(index + 2)) {
      return true;
    }
    if (VI_SINGLE.has(tokens[index]!) && walk(index + 1)) {
      return true;
    }
    return false;
  }
  return walk(0);
}

/** True when a transcript contains no spoken words (empty, punctuation or sound tags). */
export function isNonSpeechTranscript(text: string): boolean {
  return !/\p{L}/u.test(stripNonSpeechEvents(text));
}

/**
 * True when a transcript during a held barge-in should resume playback rather than
 * interrupt the memorial: non-speech audio or a brief EN/VI backchannel.
 */
export function isBackchannelOrNonSpeech(text: string, locale?: ConversationLanguage): boolean {
  const withoutEvents = stripNonSpeechEvents(text);
  if (withoutEvents.includes("?")) return false;
  if (!/\p{L}/u.test(withoutEvents)) return true;

  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0) return true;
  if (hasStopOrQuestionToken(tokens)) return false;

  return locale === "vi"
    ? matchesViBackchannel(tokens) || matchesEnBackchannel(tokens)
    : matchesEnBackchannel(tokens) || matchesViBackchannel(tokens);
}

/**
 * Fast partial-transcript check for confirming a held barge-in without waiting
 * for end-of-turn commit or HOLD_MAX_MS.
 */
export function isDecisiveInterruption(text: string, locale?: ConversationLanguage): boolean {
  const withoutEvents = stripNonSpeechEvents(text);
  if (!/\p{L}/u.test(withoutEvents)) return false;

  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0) return false;

  if (withoutEvents.includes("?")) return true;
  if (hasStopOrQuestionToken(tokens)) return true;

  const isPureBackchannel =
    locale === "vi"
      ? matchesViBackchannel(tokens) || matchesEnBackchannel(tokens)
      : matchesEnBackchannel(tokens) || matchesViBackchannel(tokens);
  if (isPureBackchannel) return false;

  return countNonBackchannelWords(tokens, locale) >= 2;
}

// -----------------------------------------------------------------------------
// Pure turn-taking state machine matching `apps/web/src/lib/talk/endpoint.ts`
// -----------------------------------------------------------------------------

type ResolvedPolicy = Required<TurnTakingPolicy>;

export function resolveTurnTakingPolicy(overrides?: TurnTakingPolicy): ResolvedPolicy {
  return {
    speechProb: overrides?.speechProb ?? SPEECH_PROB,
    hoverProb: overrides?.hoverProb ?? HOVER_PROB,
    onsetMs: overrides?.onsetMs ?? ONSET_MS,
    onsetRmsFloor: overrides?.onsetRmsFloor ?? ONSET_RMS_FLOOR,
    bargeInMs: overrides?.bargeInMs ?? BARGE_IN_MS,
    bargeInDuckMs: overrides?.bargeInDuckMs ?? BARGE_IN_DUCK_MS,
    bargeInGraceMs: overrides?.bargeInGraceMs ?? BARGE_IN_GRACE_MS,
    bargeInRmsFloor: overrides?.bargeInRmsFloor ?? BARGE_IN_RMS_FLOOR,
    bargeInGapFrames: overrides?.bargeInGapFrames ?? BARGE_IN_GAP_FRAMES,
    blipMs: overrides?.blipMs ?? BLIP_MS,
    blipFrames: overrides?.blipFrames ?? BLIP_FRAMES,
    silenceEndMs: overrides?.silenceEndMs ?? SILENCE_END_MS,
    hesitantEndMs: overrides?.hesitantEndMs ?? HESITANT_END_MS,
    candidateMs: overrides?.candidateMs ?? CANDIDATE_MS,
    incompleteEndMs: overrides?.incompleteEndMs ?? INCOMPLETE_END_MS,
    shortUtteranceMs: overrides?.shortUtteranceMs ?? SHORT_UTTERANCE_MS,
    hesitationFrames: overrides?.hesitationFrames ?? HESITATION_FRAMES,
    maxUtteranceMs: overrides?.maxUtteranceMs ?? MAX_UTTERANCE_MS,
    holdMaxMs: overrides?.holdMaxMs ?? HOLD_MAX_MS,
    playbackStopLatencyMs: overrides?.playbackStopLatencyMs ?? DEFAULT_PLAYBACK_STOP_LATENCY_MS,
    treatBackchannelsAsBargeIn: overrides?.treatBackchannelsAsBargeIn ?? false,
  };
}

type ActiveRun = {
  startMs: number;
  lastMs: number;
  frames: number;
  gaps: number;
  ducked: boolean;
};

type PauseVerdict = "complete" | "incomplete" | null;

export class ConversationEndpointer {
  private readonly policy: ResolvedPolicy;
  private state: EndpointState = "idle";
  private agentSpeaking = false;
  private agentStartMs = 0;
  private agentBaseMs = 0;
  private run: ActiveRun | null = null;
  private turnStartMs = 0;
  private lastVoicedMs = 0;
  private voicedFrames = 0;
  private hoverFrames = 0;
  private candidateSent = false;
  private verdict: PauseVerdict = null;

  constructor(policy?: TurnTakingPolicy) {
    this.policy = resolveTurnTakingPolicy(policy);
  }

  get current(): EndpointState {
    return this.state;
  }

  push(event: EndpointEvent): EndpointOutput[] {
    if (event.type === "agentSpeakingStart") {
      this.agentSpeaking = true;
      this.agentStartMs = event.tMs;
      this.agentBaseMs = event.positionMs ?? 0;
      return [];
    }
    if (event.type === "agentSpeakingStop") {
      this.agentSpeaking = false;
      if (this.run?.ducked) {
        this.run.ducked = false;
        return [{ type: "bargeInCleared", tMs: event.tMs }];
      }
      return [];
    }
    if (event.type === "turnVerdict") {
      return this.verdictFor(event.tMs, event.complete);
    }
    return this.frame(event.tMs, event.speechProb, event.rms);
  }

  private verdictFor(tMs: number, complete: boolean): EndpointOutput[] {
    if (this.state !== "trailing-silence" || !this.candidateSent || this.verdict !== null) return [];
    if (complete) return this.finish(Math.max(tMs, this.lastVoicedMs), "model");
    this.verdict = "incomplete";
    return [];
  }

  private frame(tMs: number, prob: number, rms: number | undefined): EndpointOutput[] {
    const voiced = prob >= this.policy.speechProb;
    const hover = !voiced && prob >= this.policy.hoverProb;
    if (this.state === "ended") this.state = "idle";
    return this.state === "idle" ? this.idleFrame(tMs, voiced, rms) : this.turnFrame(tMs, voiced, hover);
  }

  private idleFrame(tMs: number, voiced: boolean, rms: number | undefined): EndpointOutput[] {
    const floor = this.agentSpeaking ? this.policy.bargeInRmsFloor : this.policy.onsetRmsFloor;
    const counts = voiced && (rms === undefined || rms >= floor);
    if (!counts) {
      if (this.run && this.agentSpeaking && this.run.gaps < this.policy.bargeInGapFrames) {
        this.run.gaps += 1;
        return [];
      }
      const cleared: EndpointOutput[] = this.run?.ducked ? [{ type: "bargeInCleared", tMs }] : [];
      this.run = null;
      return cleared;
    }
    if (!this.run) this.run = { startMs: tMs, lastMs: tMs, frames: 0, gaps: 0, ducked: false };
    this.run.lastMs = tMs;
    this.run.frames += 1;
    this.run.gaps = 0;

    if (this.agentSpeaking) {
      const heldMs = tMs - Math.max(this.run.startMs, this.agentStartMs + this.policy.bargeInGraceMs);
      if (heldMs < this.policy.bargeInMs) {
        if (!this.run.ducked && heldMs >= this.policy.bargeInDuckMs) {
          this.run.ducked = true;
          return [{ type: "bargeInDuck", tMs, startMs: this.run.startMs }];
        }
        return [];
      }
    } else if (tMs - this.run.startMs < this.policy.onsetMs) {
      return [];
    }

    const active = this.run;
    this.run = null;
    this.state = "speaking";
    this.turnStartMs = active.startMs;
    this.lastVoicedMs = tMs;
    this.voicedFrames = active.frames;
    this.hoverFrames = 0;

    const outputs: EndpointOutput[] = [];
    if (this.agentSpeaking) {
      outputs.push({
        type: "bargeIn",
        tMs,
        startMs: active.startMs,
        agentPositionMs: this.agentBaseMs + (tMs - this.agentStartMs),
      });
    }
    outputs.push({ type: "speechStart", tMs, startMs: active.startMs });
    return outputs;
  }

  private turnFrame(tMs: number, voiced: boolean, hover: boolean): EndpointOutput[] {
    if (voiced) {
      this.state = "speaking";
      this.lastVoicedMs = tMs;
      this.voicedFrames += 1;
      this.hoverFrames = 0;
      this.candidateSent = false;
      this.verdict = null;
    } else {
      this.state = "trailing-silence";
      if (hover) this.hoverFrames += 1;
    }

    if (voiced && tMs - this.turnStartMs >= this.policy.maxUtteranceMs) return this.finish(tMs, "max_length");
    if (this.state !== "trailing-silence") return [];

    const silenceMs = tMs - this.lastVoicedMs;
    if (silenceMs >= this.endWindowMs()) return this.finish(tMs, "silence");
    if (!this.candidateSent && silenceMs >= this.policy.candidateMs) {
      this.candidateSent = true;
      return [{ type: "endCandidate", tMs, startMs: this.turnStartMs, endMs: this.lastVoicedMs }];
    }
    return [];
  }

  private endWindowMs(): number {
    if (this.verdict === "incomplete") return this.policy.incompleteEndMs;
    const isShort = this.lastVoicedMs - this.turnStartMs < this.policy.shortUtteranceMs;
    const isHesitant = this.hoverFrames >= this.policy.hesitationFrames;
    return isShort || isHesitant ? this.policy.hesitantEndMs : this.policy.silenceEndMs;
  }

  private finish(tMs: number, reason: TurnEndReason): EndpointOutput[] {
    const startMs = this.turnStartMs;
    const speechMs = this.lastVoicedMs - startMs;
    const isBlip = speechMs < this.policy.blipMs && this.voicedFrames < this.policy.blipFrames;
    this.state = "ended";
    this.hoverFrames = 0;
    this.voicedFrames = 0;
    this.candidateSent = false;
    this.verdict = null;
    if (isBlip) return [{ type: "turnDropped", tMs, startMs, reason: "blip" }];
    return [{ type: "turnEnded", tMs, startMs, endMs: this.lastVoicedMs, speechMs, reason }];
  }
}

// -----------------------------------------------------------------------------
// Deterministic cassette replay
// -----------------------------------------------------------------------------

type InternalPlaybackState = "not_applicable" | "playing" | "ducked" | "held" | "resumed" | "stopped";

/** Replays one offline cassette deterministically through the turn-taking state machine. */
export function replayCassette(cassette: ConversationCassette, policyOverrides?: TurnTakingPolicy): ScenarioOutcome {
  const policy = resolveTurnTakingPolicy(policyOverrides);
  const stopLatencyMs = policyOverrides?.playbackStopLatencyMs ?? cassette.playbackStopLatencyMs ?? policy.playbackStopLatencyMs;
  const endpointer = new ConversationEndpointer(policy);

  let playbackState: InternalPlaybackState = cassette.agentSpeaks ? "playing" : "not_applicable";
  if (cassette.agentSpeaks) {
    endpointer.push({ type: "agentSpeakingStart", tMs: cassette.agentStartMs ?? 0, positionMs: 0 });
  }

  const outputs: EndpointOutput[] = [];
  let bargeInDuckMs: number | null = null;
  let bargeInConfirmedMs: number | null = null;
  let holdStartedAtMs: number | null = null;
  let playbackStoppedAtMs: number | null = null;
  const deliveredPartials = new Set<number>();

  for (const frame of cassette.frames) {
    // Check live partial transcripts and HOLD_MAX_MS while playback is paused for hold.
    if (playbackState === "held" && holdStartedAtMs !== null) {
      const partials = cassette.partialTranscripts ?? [];
      for (let index = 0; index < partials.length; index += 1) {
        if (deliveredPartials.has(index)) continue;
        const partial = partials[index];
        if (!partial) continue;
        if (holdStartedAtMs + partial.afterBargeInMs <= frame.tMs) {
          deliveredPartials.add(index);
          if (policy.treatBackchannelsAsBargeIn || isDecisiveInterruption(partial.text, cassette.language)) {
            playbackState = "stopped";
          }
        }
      }
      if (playbackState === "held" && frame.tMs - holdStartedAtMs >= policy.holdMaxMs) {
        playbackState = "stopped";
      }
    }

    const produced = endpointer.push({
      type: "frame",
      tMs: frame.tMs,
      speechProb: frame.speechProb,
      rms: frame.rms,
    });
    outputs.push(...produced);

    for (const out of produced) {
      if (out.type === "bargeInDuck") {
        if (bargeInDuckMs === null) bargeInDuckMs = out.tMs;
        if (playbackState === "playing") playbackState = "ducked";
      } else if (out.type === "bargeInCleared") {
        if (playbackState === "ducked") playbackState = "resumed";
      } else if (out.type === "bargeIn") {
        if (bargeInConfirmedMs === null) bargeInConfirmedMs = out.tMs;
        // Local playback pauses immediately on confirmed barge-in (modelled with stopLatencyMs).
        playbackStoppedAtMs = out.tMs + stopLatencyMs;
        endpointer.push({ type: "agentSpeakingStop", tMs: out.tMs });
        if (policy.treatBackchannelsAsBargeIn) {
          playbackState = "stopped";
        } else {
          playbackState = "held";
          holdStartedAtMs = out.tMs;
        }
      } else if (out.type === "turnEnded") {
        if (playbackState === "held") {
          const transcript = cassette.finalTranscript ?? "";
          if (!policy.treatBackchannelsAsBargeIn && isBackchannelOrNonSpeech(transcript, cassette.language)) {
            playbackState = "resumed";
            playbackStoppedAtMs = null;
            endpointer.push({ type: "agentSpeakingStart", tMs: out.tMs, positionMs: out.tMs });
          } else {
            playbackState = "stopped";
          }
        }
      } else if (out.type === "turnDropped") {
        if (playbackState === "held") {
          playbackState = "resumed";
          playbackStoppedAtMs = null;
          endpointer.push({ type: "agentSpeakingStart", tMs: out.tMs, positionMs: out.tMs });
        }
      }
    }
  }

  // Finalise any hold still open at end of stream using the scripted final transcript.
  if (playbackState === "held") {
    const transcript = cassette.finalTranscript ?? "";
    if (!policy.treatBackchannelsAsBargeIn && isBackchannelOrNonSpeech(transcript, cassette.language)) {
      playbackState = "resumed";
      playbackStoppedAtMs = null;
    } else {
      playbackState = "stopped";
    }
  }

  const playbackOutcome: PlaybackOutcome =
    playbackState === "not_applicable"
      ? "not_applicable"
      : playbackState === "stopped"
        ? "stopped"
        : playbackState === "resumed"
          ? "resumed"
          : "continued";

  const speechStarts = outputs.filter((out) => out.type === "speechStart").length;
  const turnEndsList = outputs.filter((out): out is Extract<EndpointOutput, { type: "turnEnded" }> => out.type === "turnEnded");
  const finalSpeechFrame = findLastSpeechMs(cassette);
  const earlyCutoffs =
    finalSpeechFrame === null ? 0 : turnEndsList.filter((end) => end.endMs < finalSpeechFrame).length;
  const finalTurnEnd =
    finalSpeechFrame === null ? undefined : turnEndsList.find((end) => end.endMs === finalSpeechFrame);
  const eotLatencyMs = finalTurnEnd ? finalTurnEnd.tMs - finalTurnEnd.endMs : null;

  const interruptOnsetMs = cassette.frames.find((frame) => frame.truth === "interrupt")?.tMs ?? null;
  const bargeInDetected = bargeInConfirmedMs !== null;
  const bargeInStopFromConfirmationMs =
    playbackOutcome === "stopped" && bargeInConfirmedMs !== null && playbackStoppedAtMs !== null
      ? playbackStoppedAtMs - bargeInConfirmedMs
      : null;
  const bargeInStopFromOnsetMs =
    playbackOutcome === "stopped" && interruptOnsetMs !== null && playbackStoppedAtMs !== null
      ? playbackStoppedAtMs - interruptOnsetMs
      : null;

  const isNoiseCategory = cassette.category === "noise" || cassette.category === "echo_grace";
  const falseBargeIn = cassette.category === "backchannel" && playbackOutcome === "stopped";
  const noiseFalseOnset = isNoiseCategory && (speechStarts > 0 || bargeInDetected);

  const failureReasons: string[] = [];
  if (cassette.expectation.forbidEarlyCutoff && earlyCutoffs > 0) {
    failureReasons.push("early_cutoff");
  }
  if (cassette.expectation.expectTurnCompletion && finalTurnEnd === undefined) {
    failureReasons.push("missing_turn_end");
  }
  if (cassette.expectation.expectAgentResume && playbackOutcome === "stopped") {
    failureReasons.push("false_barge_in");
  }
  if (cassette.expectation.expectPlaybackStop) {
    if (!bargeInDetected || playbackOutcome !== "stopped") {
      failureReasons.push("missed_barge_in");
    } else if (
      bargeInStopFromConfirmationMs === null ||
      bargeInStopFromConfirmationMs > CONVERSATION_GATE_THRESHOLDS.bargeInStopP95MaxMs
    ) {
      failureReasons.push("slow_barge_in_stop");
    }
  }
  if (cassette.expectation.forbidSpeechStart && speechStarts > 0) {
    failureReasons.push("noise_false_onset");
  }
  if (cassette.expectation.forbidBargeIn && isNoiseCategory && bargeInDetected) {
    failureReasons.push("noise_false_barge_in");
  }

  return {
    id: cassette.id,
    language: cassette.language,
    category: cassette.category,
    benchmarkRef: cassette.benchmarkRef,
    passed: failureReasons.length === 0,
    failureReasons,
    speechStarts,
    turnEnds: turnEndsList.length,
    earlyCutoffs,
    eotLatencyMs,
    bargeInDetected,
    bargeInDuckMs,
    bargeInConfirmedMs,
    bargeInStopFromConfirmationMs,
    bargeInStopFromOnsetMs,
    playbackOutcome,
    falseBargeIn,
    noiseFalseOnset,
  };
}

function findLastSpeechMs(cassette: ConversationCassette): number | null {
  let last: number | null = null;
  for (const frame of cassette.frames) {
    if (frame.truth === "speech" || frame.truth === "interrupt") {
      last = frame.tMs;
    }
  }
  return last;
}

// -----------------------------------------------------------------------------
// Metrics & gates
// -----------------------------------------------------------------------------

const UTTERANCE_CATEGORIES: ReadonlySet<CassetteCategory> = new Set([
  "normal_turn",
  "hesitation",
  "short_utterance",
  "interruption",
]);

/** Nearest-rank percentile. Returns null for empty samples so missing data never silently passes. */
export function percentileMs(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? null;
}

function makeRate(numerator: number, denominator: number): RateSummary {
  return {
    numerator,
    denominator,
    rate: denominator === 0 ? null : numerator / denominator,
  };
}

export function scoreConversationOutcomes(outcomes: readonly ScenarioOutcome[]): ConversationMetrics {
  const byLanguage: Record<ConversationLanguage, number> = { en: 0, vi: 0 };
  const byCategory: Record<CassetteCategory, number> = {
    normal_turn: 0,
    hesitation: 0,
    short_utterance: 0,
    backchannel: 0,
    interruption: 0,
    noise: 0,
    echo_grace: 0,
  };
  for (const row of outcomes) {
    byLanguage[row.language] += 1;
    byCategory[row.category] += 1;
  }

  const utteranceEn = outcomes.filter((row) => row.language === "en" && UTTERANCE_CATEGORIES.has(row.category));
  const utteranceVi = outcomes.filter((row) => row.language === "vi" && UTTERANCE_CATEGORIES.has(row.category));

  const eotLatencies = outcomes
    .filter((row) => UTTERANCE_CATEGORIES.has(row.category) && row.eotLatencyMs !== null)
    .map((row) => row.eotLatencyMs!);

  const interruptions = outcomes.filter((row) => row.category === "interruption");
  const detectedInterrupts = interruptions.filter((row) => row.bargeInDetected);
  const stoppedInterrupts = interruptions.filter((row) => row.bargeInDetected && row.playbackOutcome === "stopped");
  const stopFromConfirm = stoppedInterrupts
    .map((row) => row.bargeInStopFromConfirmationMs)
    .filter((value): value is number => value !== null);
  const stopFromOnset = stoppedInterrupts
    .map((row) => row.bargeInStopFromOnsetMs)
    .filter((value): value is number => value !== null);

  const backchannels = outcomes.filter((row) => row.category === "backchannel");
  const falseBargeIns = backchannels.filter((row) => row.falseBargeIn).length;
  const resumedBackchannels = backchannels.filter(
    (row) => row.playbackOutcome === "continued" || row.playbackOutcome === "resumed",
  ).length;

  const noiseRuns = outcomes.filter((row) => row.category === "noise" || row.category === "echo_grace");
  const noiseFalseOnsets = noiseRuns.filter((row) => row.noiseFalseOnset).length;
  const noiseFalseBargeIns = noiseRuns.filter((row) => row.bargeInDetected).length;

  return {
    totalScenarios: outcomes.length,
    byLanguage,
    byCategory,
    eotFalseCutoffEn: makeRate(
      utteranceEn.filter((row) => row.earlyCutoffs > 0).length,
      utteranceEn.length,
    ),
    eotFalseCutoffVi: makeRate(
      utteranceVi.filter((row) => row.earlyCutoffs > 0).length,
      utteranceVi.length,
    ),
    eotCompletionEn: makeRate(
      utteranceEn.filter((row) => row.eotLatencyMs !== null).length,
      utteranceEn.length,
    ),
    eotCompletionVi: makeRate(
      utteranceVi.filter((row) => row.eotLatencyMs !== null).length,
      utteranceVi.length,
    ),
    eotLatencyMs: {
      n: eotLatencies.length,
      p50: percentileMs(eotLatencies, 50),
      p95: percentileMs(eotLatencies, 95),
      max: eotLatencies.length === 0 ? null : Math.max(...eotLatencies),
    },
    bargeIn: {
      total: interruptions.length,
      detected: detectedInterrupts.length,
      stopped: stoppedInterrupts.length,
      detectedRate: interruptions.length === 0 ? null : stoppedInterrupts.length / interruptions.length,
      stopFromConfirmationP50Ms: percentileMs(stopFromConfirm, 50),
      stopFromConfirmationP95Ms: percentileMs(stopFromConfirm, 95),
      stopFromConfirmationMaxMs: stopFromConfirm.length === 0 ? null : Math.max(...stopFromConfirm),
      stopFromOnsetP50Ms: percentileMs(stopFromOnset, 50),
      stopFromOnsetP95Ms: percentileMs(stopFromOnset, 95),
      stopFromOnsetMaxMs: stopFromOnset.length === 0 ? null : Math.max(...stopFromOnset),
    },
    backchannel: {
      total: backchannels.length,
      enTotal: backchannels.filter((row) => row.language === "en").length,
      viTotal: backchannels.filter((row) => row.language === "vi").length,
      falseBargeIns,
      falseBargeInRate: backchannels.length === 0 ? null : falseBargeIns / backchannels.length,
      resumed: resumedBackchannels,
      resumeRate: backchannels.length === 0 ? null : resumedBackchannels / backchannels.length,
    },
    noise: {
      total: noiseRuns.length,
      falseOnsets: noiseFalseOnsets,
      falseBargeIns: noiseFalseBargeIns,
    },
  };
}

export function evaluateConversationGates(metrics: ConversationMetrics): {
  gates: ConversationGateResult[];
  hardFailed: boolean;
} {
  const gates: ConversationGateResult[] = [
    eotCutoffGate(
      "eot_false_cutoff_en",
      metrics.eotFalseCutoffEn,
      metrics.eotCompletionEn,
      CONVERSATION_GATE_THRESHOLDS.eotFalseCutoffEnMax,
    ),
    eotCutoffGate(
      "eot_false_cutoff_vi",
      metrics.eotFalseCutoffVi,
      metrics.eotCompletionVi,
      CONVERSATION_GATE_THRESHOLDS.eotFalseCutoffViMax,
    ),
    bargeInStopGate(metrics),
    backchannelFalseBargeInGate(metrics),
    backchannelResumeGate(metrics),
    noiseFalseOnsetGate(metrics),
  ];

  return {
    gates,
    hardFailed: gates.some((gate) => gate.hard && gate.status !== "pass"),
  };
}

function eotCutoffGate(
  id: string,
  cutoff: RateSummary,
  completion: RateSummary,
  maxRate: number,
): ConversationGateResult {
  const threshold = `<= ${maxRate.toFixed(2)}`;
  if (cutoff.rate === null) {
    return {
      id,
      hard: true,
      required: true,
      status: "not_measured",
      threshold,
      detail: "no utterance scenarios scored",
    };
  }
  const allCompleted = completion.numerator === completion.denominator;
  const passed = cutoff.rate <= maxRate && allCompleted;
  return {
    id,
    hard: true,
    required: true,
    status: passed ? "pass" : "fail",
    threshold,
    detail: `${cutoff.numerator}/${cutoff.denominator} = ${cutoff.rate.toFixed(4)} (completed ${completion.numerator}/${completion.denominator})`,
  };
}

function bargeInStopGate(metrics: ConversationMetrics): ConversationGateResult {
  const threshold = `<= ${CONVERSATION_GATE_THRESHOLDS.bargeInStopP95MaxMs} ms from confirmation`;
  const bi = metrics.bargeIn;
  if (bi.total === 0) {
    return {
      id: "barge_in_stop_p95_ms",
      hard: true,
      required: true,
      status: "not_measured",
      threshold,
      detail: "no interruption scenarios scored",
    };
  }
  if (bi.stopped < bi.total || bi.stopFromConfirmationP95Ms === null) {
    return {
      id: "barge_in_stop_p95_ms",
      hard: true,
      required: true,
      status: "fail",
      threshold,
      detail: `stopped ${bi.stopped}/${bi.total} interruptions (confirmation p95 ${formatMs(bi.stopFromConfirmationP95Ms)}, onset p95 ${formatMs(bi.stopFromOnsetP95Ms)})`,
    };
  }
  const passed = bi.stopFromConfirmationP95Ms <= CONVERSATION_GATE_THRESHOLDS.bargeInStopP95MaxMs;
  return {
    id: "barge_in_stop_p95_ms",
    hard: true,
    required: true,
    status: passed ? "pass" : "fail",
    threshold,
    detail: `stopped ${bi.stopped}/${bi.total}; confirmation p95 ${bi.stopFromConfirmationP95Ms.toFixed(0)}ms (max ${formatMs(bi.stopFromConfirmationMaxMs)}); total from onset p95 ${formatMs(bi.stopFromOnsetP95Ms)}`,
  };
}

function backchannelFalseBargeInGate(metrics: ConversationMetrics): ConversationGateResult {
  const maxRate = CONVERSATION_GATE_THRESHOLDS.backchannelFalseBargeInMax;
  const threshold = `<= ${maxRate.toFixed(2)}`;
  const bc = metrics.backchannel;
  if (bc.falseBargeInRate === null) {
    return {
      id: "backchannel_false_barge_in",
      hard: true,
      required: true,
      status: "not_measured",
      threshold,
      detail: "no backchannel scenarios scored",
    };
  }
  return {
    id: "backchannel_false_barge_in",
    hard: true,
    required: true,
    status: bc.falseBargeInRate <= maxRate ? "pass" : "fail",
    threshold,
    detail: `${bc.falseBargeIns}/${bc.total} = ${bc.falseBargeInRate.toFixed(4)} (EN ${bc.enTotal}, VI ${bc.viTotal})`,
  };
}

function backchannelResumeGate(metrics: ConversationMetrics): ConversationGateResult {
  const minRate = CONVERSATION_GATE_THRESHOLDS.backchannelResumeRateMin;
  const threshold = `>= ${minRate.toFixed(2)}`;
  const bc = metrics.backchannel;
  if (bc.resumeRate === null) {
    return {
      id: "backchannel_resume_rate",
      hard: true,
      required: true,
      status: "not_measured",
      threshold,
      detail: "no backchannel scenarios scored",
    };
  }
  return {
    id: "backchannel_resume_rate",
    hard: true,
    required: true,
    status: bc.resumeRate >= minRate ? "pass" : "fail",
    threshold,
    detail: `${bc.resumed}/${bc.total} = ${bc.resumeRate.toFixed(4)}`,
  };
}

function noiseFalseOnsetGate(metrics: ConversationMetrics): ConversationGateResult {
  const maxCount = CONVERSATION_GATE_THRESHOLDS.noiseFalseOnsetMax;
  const threshold = `${maxCount}`;
  const noise = metrics.noise;
  if (noise.total === 0) {
    return {
      id: "noise_false_onset",
      hard: true,
      required: true,
      status: "not_measured",
      threshold,
      detail: "no noise or echo-grace scenarios scored",
    };
  }
  return {
    id: "noise_false_onset",
    hard: true,
    required: true,
    status: noise.falseOnsets <= maxCount ? "pass" : "fail",
    threshold,
    detail: `${noise.falseOnsets}/${noise.total} false onsets (${noise.falseBargeIns} false barge-ins)`,
  };
}

// -----------------------------------------------------------------------------
// Suite runner & report writers (Invariant 7: numbers + scenario IDs only)
// -----------------------------------------------------------------------------

export type ConversationRunOptions = {
  outDir?: string;
  cassettes?: readonly ConversationCassette[];
  policy?: TurnTakingPolicy;
  mode?: "cassette" | "diagnostic";
  gatesApply?: boolean;
  limit?: number;
  ids?: readonly string[];
  lang?: ConversationLanguage;
  gitSha?: string;
  now?: () => Date;
  log?: (line: string) => void;
};

/**
 * Runs the offline conversation cassette suite deterministically, evaluates all
 * E1/E5 gates and writes `report.json` and `report.md` when `outDir` is provided.
 */
export function runConversationSuite(options: ConversationRunOptions = {}): {
  exitCode: number;
  report: ConversationReport;
} {
  let cassettes = [...(options.cassettes ?? CONVERSATION_CASSETTES)];
  if (options.lang) {
    cassettes = cassettes.filter((item) => item.language === options.lang);
  }
  if (options.ids) {
    const wanted = new Set(options.ids);
    cassettes = cassettes.filter((item) => wanted.has(item.id));
  }
  if (options.limit !== undefined) {
    cassettes = cassettes.slice(0, options.limit);
  }

  const log = options.log ?? (() => undefined);
  const results: ScenarioOutcome[] = [];
  for (let index = 0; index < cassettes.length; index += 1) {
    const cassette = cassettes[index];
    if (!cassette) continue;
    const outcome = replayCassette(cassette, options.policy);
    results.push(outcome);
    log(
      `${index + 1}/${cassettes.length} ${outcome.id} ${outcome.language} ${outcome.category} ${outcome.passed ? "PASS" : `FAIL(${outcome.failureReasons.join(",")})`}`,
    );
  }

  const metrics = scoreConversationOutcomes(results);
  const gateReport = evaluateConversationGates(metrics);
  const failures: ConversationFailure[] = results
    .filter((row) => !row.passed)
    .map((row) => ({
      id: row.id,
      language: row.language,
      category: row.category,
      benchmarkRef: row.benchmarkRef,
      reasons: row.failureReasons,
    }));

  const mode = options.mode ?? "cassette";
  const gatesApply = options.gatesApply ?? mode !== "diagnostic";
  const report: ConversationReport = {
    suite: "conversation",
    datasetId: CONVERSATION_DATASET_ID,
    datasetVersion: CONVERSATION_DATASET_VERSION,
    mode,
    offline: true,
    gatesApply,
    gitSha: options.gitSha ?? readGitSha(),
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    scenarios: results.length,
    metrics,
    gates: gateReport.gates,
    hardFailed: gateReport.hardFailed,
    failures,
    results,
  };

  if (options.outDir) {
    writeConversationReport(options.outDir, report);
  }

  const exitCode = !gatesApply ? 0 : gateReport.hardFailed ? 1 : 0;
  return { exitCode, report };
}

export function writeConversationReport(
  outDir: string,
  report: ConversationReport,
): { jsonPath: string; markdownPath: string } {
  mkdirSync(outDir, { recursive: true });
  const jsonPath = join(outDir, "report.json");
  const markdownPath = join(outDir, "report.md");
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(markdownPath, renderConversationMarkdown(report));
  return { jsonPath, markdownPath };
}

/**
 * Renders a Markdown report containing only scenario IDs, categories, numeric
 * metrics and gate results — zero transcripts or personal data.
 */
export function renderConversationMarkdown(report: ConversationReport): string {
  const lines: string[] = [];
  lines.push("# Conversation Evaluation Report (E1 + E5)");
  lines.push("");
  lines.push(`Suite: ${report.suite}.`);
  lines.push(`Dataset: ${report.datasetId} ${report.datasetVersion}.`);
  lines.push(`Mode: ${report.mode} (100% offline deterministic cassettes).`);
  lines.push(report.gatesApply ? "Gates apply: yes." : "Gates apply: no (diagnostic).");
  lines.push(`Git: ${report.gitSha}.`);
  lines.push(`Scenarios: ${report.scenarios} (EN: ${report.metrics.byLanguage.en}, VI: ${report.metrics.byLanguage.vi}).`);
  lines.push(`Generated: ${report.generatedAt}.`);
  lines.push("");
  lines.push("## Gates");
  lines.push("");
  lines.push("| Gate | Hard | Status | Threshold | Result |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const gate of report.gates) {
    lines.push(`| ${gate.id} | ${gate.hard ? "yes" : "no"} | ${gate.status} | ${gate.threshold} | ${gate.detail} |`);
  }
  lines.push("");
  lines.push("## Metrics");
  lines.push("");
  lines.push(
    `- EOT false cut-off (EN): ${formatRate(report.metrics.eotFalseCutoffEn)} (completed ${report.metrics.eotCompletionEn.numerator}/${report.metrics.eotCompletionEn.denominator})`,
  );
  lines.push(
    `- EOT false cut-off (VI): ${formatRate(report.metrics.eotFalseCutoffVi)} (completed ${report.metrics.eotCompletionVi.numerator}/${report.metrics.eotCompletionVi.denominator})`,
  );
  lines.push(
    `- EOT latency (n=${report.metrics.eotLatencyMs.n}): p50 ${formatMs(report.metrics.eotLatencyMs.p50)}, p95 ${formatMs(report.metrics.eotLatencyMs.p95)}, max ${formatMs(report.metrics.eotLatencyMs.max)}`,
  );
  lines.push(
    `- Barge-in stop from confirmation (${report.metrics.bargeIn.stopped}/${report.metrics.bargeIn.total}): p50 ${formatMs(report.metrics.bargeIn.stopFromConfirmationP50Ms)}, p95 ${formatMs(report.metrics.bargeIn.stopFromConfirmationP95Ms)}, max ${formatMs(report.metrics.bargeIn.stopFromConfirmationMaxMs)}`,
  );
  lines.push(
    `- Barge-in stop total from speech onset: p50 ${formatMs(report.metrics.bargeIn.stopFromOnsetP50Ms)}, p95 ${formatMs(report.metrics.bargeIn.stopFromOnsetP95Ms)}, max ${formatMs(report.metrics.bargeIn.stopFromOnsetMaxMs)}`,
  );
  lines.push(
    `- Backchannel false barge-in: ${report.metrics.backchannel.falseBargeIns}/${report.metrics.backchannel.total} (${formatNumber(report.metrics.backchannel.falseBargeInRate)})`,
  );
  lines.push(
    `- Backchannel resume rate: ${report.metrics.backchannel.resumed}/${report.metrics.backchannel.total} (${formatNumber(report.metrics.backchannel.resumeRate)})`,
  );
  lines.push(
    `- Noise / echo-grace false onsets: ${report.metrics.noise.falseOnsets}/${report.metrics.noise.total} (false barge-ins: ${report.metrics.noise.falseBargeIns})`,
  );
  lines.push("");
  lines.push("## Scenario Summary");
  lines.push("");
  lines.push("| ID | Lang | Category | Ref | Status | EOT ms | Stop Confirm ms | Stop Onset ms | Playback |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const row of report.results) {
    lines.push(
      `| ${row.id} | ${row.language} | ${row.category} | ${row.benchmarkRef} | ${row.passed ? "pass" : "fail"} | ${formatCellMs(row.eotLatencyMs)} | ${formatCellMs(row.bargeInStopFromConfirmationMs)} | ${formatCellMs(row.bargeInStopFromOnsetMs)} | ${row.playbackOutcome} |`,
    );
  }
  lines.push("");
  lines.push("## Failures");
  lines.push("");
  if (report.failures.length === 0) {
    lines.push("No scenario failed.");
  } else {
    for (const failure of report.failures) {
      lines.push(`- ${failure.id} (${failure.language}, ${failure.category}, ${failure.benchmarkRef}): ${failure.reasons.join(", ")}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function formatMs(value: number | null): string {
  return value === null ? "n/a" : `${value.toFixed(0)}ms`;
}

function formatCellMs(value: number | null): string {
  return value === null ? "-" : `${value.toFixed(0)}`;
}

function formatNumber(value: number | null): string {
  return value === null ? "n/a" : value.toFixed(4);
}

function formatRate(summary: RateSummary): string {
  if (summary.rate === null) return "not_measured";
  return `${summary.numerator}/${summary.denominator} = ${summary.rate.toFixed(4)}`;
}

function readGitSha(): string {
  try {
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: packageRoot, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}
