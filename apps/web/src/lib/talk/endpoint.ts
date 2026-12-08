import { isBackchannelOrNonSpeech } from "./false-barge-in";

/**
 * End-of-turn for hands-free talk. Pure: no DOM, no audio, no timers.
 *
 * The browser VAD gives one speech probability per frame (about 32 ms at 16 kHz). This machine turns
 * that stream into user turns: when a turn starts, when it ends, and when the user cuts across the
 * memorial's voice. The caller decides what to record and send.
 *
 * States: idle -> speaking -> trailing-silence -> ended (then idle again on the next frame).
 */

/** At or above this probability a frame is voiced. */
export const SPEECH_PROB = 0.6;
/** Between this and SPEECH_PROB a frame is hesitant: not voice, not silence. */
export const HOVER_PROB = 0.3;
/** Voiced time needed before a user turn starts. */
export const ONSET_MS = 120;
/**
 * Frame loudness (RMS of the 16 kHz frame, full scale 1.0) below which a voiced frame cannot open a new turn while the
 * memorial is silent: about -48 dBFS. Quiet ambient hum, distant television or microphone clicks sit below it; soft
 * speech sits above. Applies only while idle; frames without an rms value are not gated.
 */
export const ONSET_RMS_FLOOR = 0.004;
/**
 * Voiced time, above the loudness floor and after the grace window, that confirms an interruption of the memorial's
 * voice. Shorter sounds are backchannels ("mm-hm", "yeah"). LiveKit Agents uses 0.5 s (`min_interruption_duration`).
 */
export const BARGE_IN_MS = 500;
/**
 * Voiced time that lowers the memorial's voice while the interruption is unconfirmed, so the listener hears it yield at
 * once. A run that breaks before BARGE_IN_MS restores the volume (bargeInCleared); one that reaches it stops playback.
 */
export const BARGE_IN_DUCK_MS = 250;
/**
 * After the memorial's voice starts for the first time in a session, interruptions are not counted for this long:
 * echo cancellation needs time to converge and the first syllables otherwise leak back as "user speech". Speech that
 * continues past it still counts, from the end of the window.
 */
export const BARGE_IN_GRACE_MS = 1000;
/** Shorter grace window on subsequent agent turns once hardware AEC has already converged in this session. */
export const BARGE_IN_CONVERGED_GRACE_MS = 300;
/**
 * Frame loudness (RMS of the 16 kHz frame, full scale 1.0) below which a voiced frame cannot interrupt: about -42 dBFS.
 * Residual echo after cancellation and distant room speech sit below it; a speaker at the device sits well above.
 * Applies only while the memorial speaks. Frames without an rms value are not gated.
 */
export const BARGE_IN_RMS_FLOOR = 0.008;
/** Bounds and EMA smoothing factor for ambient room noise floor adaptation. */
export const NOISE_FLOOR_MIN_RMS = 0.003;
export const NOISE_FLOOR_MAX_RMS = 0.025;
export const NOISE_FLOOR_EMA_ALPHA = 0.05;
/**
 * Unvoiced frames an interruption run may contain while the memorial speaks (VAD dips mid-word). Kept at 1: the
 * 2026-12-07 echo probe (docs/quality/probes/echo-barge-in-probe.json) showed a 256 ms bridge raised false barge-ins
 * from echo (4 to 6 of 8 trials) and did not shorten the confirmation, because the gaps between words in the probe
 * clip run about 450 ms when measured against the loudness floor.
 */
export const BARGE_IN_GAP_FRAMES = 1;
/** A voiced run shorter than this with fewer than BLIP_FRAMES voiced frames is a blip (cough, "mm"). */
export const BLIP_MS = 250;
export const BLIP_FRAMES = 2;
/**
 * Silence that ends a turn. People reminiscing pause mid-thought; 1.5 s keeps most of those inside the turn while a
 * finished question still feels answered promptly. This is the fallback when no end-of-turn verdict arrives.
 */
export const SILENCE_END_MS = 1500;
/** Silence that ends a turn when the utterance is short or the speaker was hesitating ("so... um..."). */
export const HESITANT_END_MS = 2800;
/** Fast silence window for pure backchannel acknowledgements ("mm-hm", "yeah", "dạ") so held audio resumes promptly. */
export const BACKCHANNEL_END_MS = 550;
/**
 * Trailing silence that asks the end-of-turn model for a verdict. Once per pause. Short enough that the verdict
 * usually arrives before SILENCE_END_MS, long enough that a comma-sized breath does not ask.
 */
export const CANDIDATE_MS = 400;
/**
 * Silence that ends a turn after the model says the speaker has not finished (capped at 3 s for normal speech,
 * with a 1.2 s re-evaluation unless lexically hesitant).
 */
export const INCOMPLETE_END_MS = 3000;
/** Additional silence after an incomplete verdict before running one re-evaluation (skipped on hesitant tails). */
export const INCOMPLETE_REEVAL_MS = 1200;
/** Extended incomplete cap when the speaker left an explicit lexical hesitation tail ("and...", "nhưng mà..."). */
export const HESITANT_INCOMPLETE_END_MS = 4200;
/** Smart Turn completion probability thresholds modulated by live partial lexical cues. */
export const LEXICAL_THRESHOLD_NEUTRAL = 0.5;
export const LEXICAL_THRESHOLD_HESITANT = 0.78;
// Raised from 0.38 (owner trial, 2026-12-07): on AMI pauses after sentence-final punctuation the 0.38 threshold
// cut 59 to 67% of holds short; 0.78 cuts 42 to 44% at 46 to 51% recall (docs/quality/probes/smart-turn-real-audio.md).
export const LEXICAL_THRESHOLD_COMPLETE = 0.78;
/**
 * Most extra silence a complete verdict may wait before it ends the turn (adaptive patience). Learned per session from
 * this listener's resumed pauses (continuation.ts `nextPatience`), as LiveKit's dynamic endpointing learns its minimum
 * delay. CANDIDATE_MS plus this stays under SILENCE_END_MS, so the silence fallback is never slower than before.
 */
export const MAX_COMMIT_PATIENCE_MS = 1000;
/** Speech shorter than this is "short": the speaker may only be answering. */
export const SHORT_UTTERANCE_MS = 1500;
/** Hesitant frames after the last voiced frame that count as hesitation. One transition frame does not. */
export const HESITATION_FRAMES = 2;
/** Longest turn. Matches the server's transcribe limit. */
export const MAX_UTTERANCE_MS = 60_000;

export type LexicalState = "hesitant_tail" | "complete_punct" | "backchannel_only" | "neutral";

const PURE_FILLER_TOKENS = new Set(["um", "uh", "uhm", "er", "erm", "hmm", "ừm", "ờ"]);

const EN_HESITANT_TAIL_SINGLE = new Set([
  "and",
  "or",
  "but",
  "so",
  "because",
  "cause",
  "if",
  "when",
  "while",
  "although",
  "though",
  "that",
  "which",
  "who",
  "where",
  "with",
  "about",
  "for",
  "from",
  "to",
  "of",
  "in",
  "on",
  "at",
  "the",
  "a",
  "an",
  "my",
  "our",
  "their",
  "his",
  "her",
  "um",
  "uh",
  "uhm",
  "er",
  "erm",
  "like",
  "well",
  "maybe",
]);

const EN_HESITANT_TAIL_PAIR = new Set([
  "you know",
  "i mean",
  "sort of",
  "kind of",
  "going to",
  "used to",
  "want to",
  "wanted to",
  "trying to",
  "about the",
  "in the",
  "on the",
  "at the",
  "to the",
  "for the",
  "and then",
  "or maybe",
]);

const VI_HESITANT_TAIL_SINGLE = new Set([
  "và",
  "nhưng",
  "mà",
  "nên",
  "vì",
  "nếu",
  "khi",
  "lúc",
  "với",
  "về",
  "cho",
  "của",
  "ở",
  "trong",
  "trên",
  "là",
  "thì",
  "hay",
  "hoặc",
  "như",
  "để",
  "tại",
  "ừm",
  "ờ",
  "kiểu",
  "cái",
  "một",
  "những",
  "các",
]);

const VI_HESITANT_TAIL_PAIR = new Set([
  "nhưng mà",
  "tại vì",
  "bởi vì",
  "thế nên",
  "cho nên",
  "sau đó",
  "rồi thì",
  "kiểu như",
  "ý là",
  "nghĩa là",
  "tức là",
  "với lại",
  "còn nữa",
  "thế còn",
  "hình như",
  "chắc là",
  "có lẽ",
  "hồi đó",
]);

/**
 * Pure lexical end-of-turn signal derived from a live partial transcript (EN + VI).
 * Raises the Smart Turn threshold & extends silence on hesitation tails, lowers the threshold on
 * complete sentence-ending punctuation, and identifies pure backchannels for fast 550 ms release.
 */
export function lexicalState(partial: string, locale?: "en" | "vi"): LexicalState {
  const trimmed = partial.normalize("NFC").trim();
  if (!trimmed) return "neutral";
  const withoutEvents = trimmed.replace(/\([^)]*\)|\[[^\]]*\]/gu, " ").trim();
  if (!/\p{L}/u.test(withoutEvents)) return "neutral";

  // Explicit trailing ellipsis ("and...", "hồi đó…") always marks hesitation.
  if (/(\.{2,}|…)\s*$/u.test(withoutEvents)) return "hesitant_tail";

  const trailingCommaOrDash = /[,—–-]\s*$/u.test(withoutEvents);
  const tokens = withoutEvents
    .toLocaleLowerCase(locale === "vi" ? "vi" : "en")
    .replace(/[^\p{L}\p{N}'-]+/gu, " ")
    .split(/\s+/u)
    .map((t) => t.replace(/^['-]+|['-]+$/gu, ""))
    .filter(Boolean);
  if (tokens.length === 0) return "neutral";

  // Pure standalone hesitation filler ("um", "uh", "ừm", "ờ") signals speaker is still starting a thought.
  if (tokens.length === 1 && PURE_FILLER_TOKENS.has(tokens[0]!)) {
    return "hesitant_tail";
  }

  // Pure backchannel acknowledgement ("yeah", "mm-hm", "dạ", "ừ", "đúng rồi") without trailing comma/dash.
  if (!trailingCommaOrDash && isBackchannelOrNonSpeech(withoutEvents, locale)) {
    return "backchannel_only";
  }

  const last = tokens[tokens.length - 1]!;
  const lastTwo = tokens.length >= 2 ? `${tokens[tokens.length - 2]} ${last}` : "";

  if (
    trailingCommaOrDash ||
    EN_HESITANT_TAIL_PAIR.has(lastTwo) ||
    VI_HESITANT_TAIL_PAIR.has(lastTwo) ||
    EN_HESITANT_TAIL_SINGLE.has(last) ||
    VI_HESITANT_TAIL_SINGLE.has(last)
  ) {
    return "hesitant_tail";
  }

  if (/[.?!]\s*$/u.test(withoutEvents)) {
    return "complete_punct";
  }

  return "neutral";
}

export type EndpointState = "idle" | "speaking" | "trailing-silence" | "ended";

export type EndpointEvent =
  | { type: "frame"; tMs: number; speechProb: number; rms?: number }
  | { type: "agentSpeakingStart"; tMs: number; positionMs?: number }
  | { type: "agentSpeakingStop"; tMs: number }
  | { type: "partial"; lexical: LexicalState; tMs?: number }
  /**
   * The end-of-turn model's answer for the pause that the last endCandidate asked about. Ignored unless that pause
   * is still open. When `probability` is supplied, the lexical-modulated threshold applies; otherwise `complete` is used.
   */
  | { type: "turnVerdict"; tMs: number; complete: boolean; probability?: number };

export type EndpointOutput =
  /** A user turn has started. startMs is the first voiced frame, for pre-roll. */
  | { type: "speechStart"; tMs: number; startMs: number }
  /** The user spoke over the memorial's voice. agentPositionMs is where that voice had got to. */
  | { type: "bargeIn"; tMs: number; startMs: number; agentPositionMs: number }
  /** Possible interruption: lower the memorial's voice now. Followed by bargeIn or bargeInCleared. */
  | { type: "bargeInDuck"; tMs: number; startMs: number }
  /**
   * The possible interruption ended before it was confirmed (a backchannel): restore the memorial's voice. startMs and
   * endMs bound the cleared sound (first and last voiced frame) when the run ended on its own, so a caller can transcribe
   * it for a repair request ("what?"). Absent when the speaking state ended first.
   */
  | { type: "bargeInCleared"; tMs: number; startMs?: number; endMs?: number }
  /**
   * The pause has reached CANDIDATE_MS. The caller may answer with a turnVerdict for this pause. Emitted once per pause.
   * endMs is the last voiced frame before the pause.
   */
  | { type: "endCandidate"; tMs: number; startMs: number; endMs: number }
  /** A user turn is complete. endMs is the last voiced frame. */
  | { type: "turnEnded"; tMs: number; startMs: number; endMs: number; speechMs: number; reason: TurnEndReason }
  /** A turn finished but was too small to be speech. Nothing should be sent. */
  | { type: "turnDropped"; tMs: number; startMs: number; reason: "blip" };

/** "model": the end-of-turn model said the turn was complete. */
/**
 * Why a turn ended. "silence": no verdict and the fallback window passed. "incomplete_window": the window after an
 * incomplete verdict passed. "backchannel": a short sound alone passed its 550 ms window. Logged per turn with no content.
 */
export type TurnEndReason = "silence" | "max_length" | "model" | "incomplete_window" | "backchannel";

type Run = { startMs: number; lastMs: number; frames: number; gaps: number; ducked: boolean };

export class Endpointer {
  private state: EndpointState = "idle";
  private agentSpeaking = false;
  private agentStartMs = 0;
  private agentBaseMs = 0;
  private activeGraceMs = BARGE_IN_GRACE_MS;
  private aecConverged = false;
  /** Ambient room noise floor EMA (clamped to [0.003, 0.025]), updated on idle unvoiced frames. */
  private noiseFloorRms = ONSET_RMS_FLOOR;
  /** Voiced frames that may still become a turn. */
  private run: Run | null = null;
  private turnStartMs = 0;
  private lastVoicedMs = 0;
  private voicedFrames = 0;
  /** Hesitant frames since the last voiced frame. */
  private hoverFrames = 0;
  /** The current pause has reached CANDIDATE_MS and asked for a verdict. Reset when speech resumes. */
  private candidateSent = false;
  /** True while waiting on a verdict for the latest endCandidate. */
  private awaitingVerdict = false;
  /** True after an incomplete verdict extended the current pause. */
  private hadIncompleteVerdict = false;
  /** Timestamp of the incomplete verdict for scheduling one 1200 ms re-evaluation unless hesitant. */
  private incompleteAtMs: number | null = null;
  /** True once the single 1200 ms post-incomplete re-evaluation has been requested for this pause. */
  private reevalSent = false;
  /** Latest live partial lexical signal for the current turn. */
  private lexical: LexicalState = "neutral";
  /** Extra silence a complete verdict waits for before ending the turn. 0 ends it at once. */
  private commitPatienceMs = 0;
  /** A complete verdict is waiting for the patience window. Cleared when speech resumes. */
  private pendingComplete = false;

  /** Sets the adaptive patience, clamped to [0, MAX_COMMIT_PATIENCE_MS]. Applies from the next verdict. */
  setCommitPatience(ms: number): void {
    this.commitPatienceMs = Number.isFinite(ms) ? Math.max(0, Math.min(MAX_COMMIT_PATIENCE_MS, Math.round(ms))) : 0;
  }

  get commitPatience(): number {
    return this.commitPatienceMs;
  }

  get current(): EndpointState {
    return this.state;
  }

  /** Smart Turn probability threshold modulated by live lexical state. */
  get turnCompleteThreshold(): number {
    if (this.lexical === "hesitant_tail") return LEXICAL_THRESHOLD_HESITANT;
    if (this.lexical === "complete_punct") return LEXICAL_THRESHOLD_COMPLETE;
    return LEXICAL_THRESHOLD_NEUTRAL;
  }

  /** Current adaptive ambient room noise floor RMS estimate. */
  get currentNoiseFloorRms(): number {
    return this.noiseFloorRms;
  }

  /** Adaptive barge-in RMS floor derived from ambient room noise, never below BARGE_IN_RMS_FLOOR. */
  get currentBargeInFloor(): number {
    return Math.max(BARGE_IN_RMS_FLOOR, Math.min(NOISE_FLOOR_MAX_RMS * 2, this.noiseFloorRms * 2));
  }

  push(event: EndpointEvent): EndpointOutput[] {
    if (event.type === "agentSpeakingStart") {
      this.agentSpeaking = true;
      this.agentStartMs = event.tMs;
      this.agentBaseMs = event.positionMs ?? 0;
      this.activeGraceMs = this.aecConverged ? BARGE_IN_CONVERGED_GRACE_MS : BARGE_IN_GRACE_MS;
      return [];
    }
    if (event.type === "agentSpeakingStop") {
      if (this.agentSpeaking && event.tMs - this.agentStartMs >= this.activeGraceMs) {
        this.aecConverged = true;
      }
      this.agentSpeaking = false;
      if (this.run?.ducked) {
        this.run.ducked = false;
        return [{ type: "bargeInCleared", tMs: event.tMs }];
      }
      return [];
    }
    if (event.type === "partial") {
      this.lexical = event.lexical;
      return [];
    }
    if (event.type === "turnVerdict") return this.verdictFor(event.tMs, event.complete, event.probability);
    return this.frame(event.tMs, event.speechProb, event.rms);
  }

  /**
   * Applies a verdict only to an open pause awaiting one. A verdict that arrives after the turn ended, after the
   * speaker resumed, or for a pause that never asked is ignored, so the fixed windows stay the fallback.
   */
  private verdictFor(tMs: number, complete: boolean, probability?: number): EndpointOutput[] {
    if (this.state !== "trailing-silence" || !this.awaitingVerdict) return [];
    const resolvedComplete =
      typeof probability === "number" && Number.isFinite(probability)
        ? probability >= this.turnCompleteThreshold
        : complete;
    this.awaitingVerdict = false;
    if (resolvedComplete) {
      // With patience learned from this listener's resumed pauses, wait for the extra silence before ending the turn.
      if (this.commitPatienceMs > 0 && tMs - this.lastVoicedMs < CANDIDATE_MS + this.commitPatienceMs) {
        this.pendingComplete = true;
        return [];
      }
      return this.finish(Math.max(tMs, this.lastVoicedMs), "model");
    }
    this.hadIncompleteVerdict = true;
    this.incompleteAtMs = tMs;
    return [];
  }

  private frame(tMs: number, prob: number, rms: number | undefined): EndpointOutput[] {
    const voiced = prob >= SPEECH_PROB;
    const hover = !voiced && prob >= HOVER_PROB;
    if (this.agentSpeaking && !this.aecConverged && tMs - this.agentStartMs >= this.activeGraceMs) {
      this.aecConverged = true;
    }
    if (this.state === "ended") this.state = "idle";
    return this.state === "idle" ? this.idleFrame(tMs, voiced, rms) : this.turnFrame(tMs, voiced, hover);
  }

  private idleFrame(tMs: number, voiced: boolean, rms: number | undefined): EndpointOutput[] {
    // Track ambient room noise floor on idle unvoiced frames while the memorial is silent.
    if (!voiced && !this.agentSpeaking && rms !== undefined && Number.isFinite(rms)) {
      const clamped = Math.max(NOISE_FLOOR_MIN_RMS, Math.min(NOISE_FLOOR_MAX_RMS, rms));
      this.noiseFloorRms = this.noiseFloorRms * (1 - NOISE_FLOOR_EMA_ALPHA) + clamped * NOISE_FLOOR_EMA_ALPHA;
    }
    // While idle, quiet ambient hum cannot open a turn; while the memorial speaks, residual echo cannot interrupt.
    const floor = this.agentSpeaking ? this.currentBargeInFloor : ONSET_RMS_FLOOR;
    const counts = voiced && (rms === undefined || rms >= floor);
    if (!counts) {
      // A short dip inside an interruption run is tolerated; the VAD drops single frames mid-word.
      if (this.run && this.agentSpeaking && this.run.gaps < BARGE_IN_GAP_FRAMES) {
        this.run.gaps += 1;
        return [];
      }
      // An unconfirmed run that breaks is noise or a backchannel: a cough, "mm", a door.
      const cleared: EndpointOutput[] = this.run?.ducked
        ? [{ type: "bargeInCleared", tMs, startMs: this.run.startMs, endMs: this.run.lastMs }]
        : [];
      this.run = null;
      return cleared;
    }
    if (!this.run) this.run = { startMs: tMs, lastMs: tMs, frames: 0, gaps: 0, ducked: false };
    this.run.lastMs = tMs;
    this.run.frames += 1;
    this.run.gaps = 0;
    if (this.agentSpeaking) {
      // Time held after the grace window. Speech that began inside the window counts from its end.
      const heldMs = tMs - Math.max(this.run.startMs, this.agentStartMs + this.activeGraceMs);
      if (heldMs < BARGE_IN_MS) {
        if (!this.run.ducked && heldMs >= BARGE_IN_DUCK_MS) {
          this.run.ducked = true;
          return [{ type: "bargeInDuck", tMs, startMs: this.run.startMs }];
        }
        return [];
      }
    } else if (tMs - this.run.startMs < ONSET_MS) {
      return [];
    }

    const run = this.run;
    this.run = null;
    this.state = "speaking";
    this.turnStartMs = run.startMs;
    this.lastVoicedMs = tMs;
    this.voicedFrames = run.frames;
    this.hoverFrames = 0;
    this.lexical = "neutral";

    const out: EndpointOutput[] = [];
    if (this.agentSpeaking) {
      out.push({
        type: "bargeIn",
        tMs,
        startMs: run.startMs,
        agentPositionMs: this.agentBaseMs + (tMs - this.agentStartMs),
      });
    }
    out.push({ type: "speechStart", tMs, startMs: run.startMs });
    return out;
  }

  private turnFrame(tMs: number, voiced: boolean, hover: boolean): EndpointOutput[] {
    if (voiced) {
      this.state = "speaking";
      this.lastVoicedMs = tMs;
      this.voicedFrames += 1;
      this.hoverFrames = 0;
      // Speech resumed: the next pause is a new pause and may ask for its own verdict.
      this.candidateSent = false;
      this.pendingComplete = false;
      this.awaitingVerdict = false;
      this.hadIncompleteVerdict = false;
      this.incompleteAtMs = null;
      this.reevalSent = false;
    } else {
      this.state = "trailing-silence";
      if (hover) this.hoverFrames += 1;
    }

    // The cap counts speech. Trailing silence is ended by the silence window, not by the cap.
    if (voiced && tMs - this.turnStartMs >= MAX_UTTERANCE_MS) return this.finish(tMs, "max_length");
    if (this.state !== "trailing-silence") return [];

    const silenceMs = tMs - this.lastVoicedMs;
    if (this.pendingComplete && silenceMs >= CANDIDATE_MS + this.commitPatienceMs) return this.finish(tMs, "model");
    if (silenceMs >= this.endWindowMs()) return this.finish(tMs, this.silenceEndReason());
    if (!this.candidateSent && silenceMs >= CANDIDATE_MS) {
      this.candidateSent = true;
      this.awaitingVerdict = true;
      return [{ type: "endCandidate", tMs, startMs: this.turnStartMs, endMs: this.lastVoicedMs }];
    }
    if (
      this.hadIncompleteVerdict &&
      !this.awaitingVerdict &&
      !this.reevalSent &&
      this.lexical !== "hesitant_tail" &&
      this.incompleteAtMs !== null &&
      tMs - this.incompleteAtMs >= INCOMPLETE_REEVAL_MS
    ) {
      this.reevalSent = true;
      this.awaitingVerdict = true;
      return [{ type: "endCandidate", tMs, startMs: this.turnStartMs, endMs: this.lastVoicedMs }];
    }
    return [];
  }

  /**
   * Silence that ends the turn now.
   * - Pure backchannels resolve fast at BACKCHANNEL_END_MS (550 ms) so held voice resumes promptly.
   * - An incomplete verdict caps normal pauses at INCOMPLETE_END_MS (3000 ms), or HESITANT_INCOMPLETE_END_MS on hesitation tails.
   * - Otherwise stretched for hesitant tails, short utterances, or acoustic hover hesitation.
   */
  private silenceEndReason(): TurnEndReason {
    if (this.lexical === "backchannel_only") return "backchannel";
    if (this.hadIncompleteVerdict) return "incomplete_window";
    return "silence";
  }

  private endWindowMs(): number {
    if (this.lexical === "backchannel_only") return BACKCHANNEL_END_MS;
    if (this.hadIncompleteVerdict) {
      return this.lexical === "hesitant_tail" ? HESITANT_INCOMPLETE_END_MS : INCOMPLETE_END_MS;
    }
    if (this.lexical === "hesitant_tail") return HESITANT_END_MS;
    const short = this.lastVoicedMs - this.turnStartMs < SHORT_UTTERANCE_MS;
    const hesitant = this.hoverFrames >= HESITATION_FRAMES;
    return short || hesitant ? HESITANT_END_MS : SILENCE_END_MS;
  }

  private finish(tMs: number, reason: TurnEndReason): EndpointOutput[] {
    const startMs = this.turnStartMs;
    const speechMs = this.lastVoicedMs - startMs;
    const blip = speechMs < BLIP_MS && this.voicedFrames < BLIP_FRAMES;
    this.state = "ended";
    this.hoverFrames = 0;
    this.voicedFrames = 0;
    this.candidateSent = false;
    this.awaitingVerdict = false;
    this.hadIncompleteVerdict = false;
    this.incompleteAtMs = null;
    this.reevalSent = false;
    this.pendingComplete = false;
    this.lexical = "neutral";
    if (blip) return [{ type: "turnDropped", tMs, startMs, reason: "blip" }];
    return [{ type: "turnEnded", tMs, startMs, endMs: this.lastVoicedMs, speechMs, reason }];
  }
}

export function createEndpointer(): Endpointer {
  return new Endpointer();
}

