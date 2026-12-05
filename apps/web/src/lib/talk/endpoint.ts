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
 * After the memorial's voice starts, interruptions are not counted for this long: echo cancellation needs time to
 * converge and the first syllables otherwise leak back as "user speech". Speech that continues past it still counts,
 * from the end of the window.
 */
export const BARGE_IN_GRACE_MS = 1000;
/**
 * Frame loudness (RMS of the 16 kHz frame, full scale 1.0) below which a voiced frame cannot interrupt: about -42 dBFS.
 * Residual echo after cancellation and distant room speech sit below it; a speaker at the device sits well above.
 * Applies only while the memorial speaks. Frames without an rms value are not gated.
 */
export const BARGE_IN_RMS_FLOOR = 0.008;
/** Unvoiced frames an interruption run may contain while the memorial speaks (VAD dips mid-word). */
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
/**
 * Trailing silence that asks the end-of-turn model for a verdict. Once per pause. Short enough that the verdict
 * usually arrives before SILENCE_END_MS, long enough that a comma-sized breath does not ask.
 */
export const CANDIDATE_MS = 400;
/**
 * Silence that ends a turn after the model says the speaker has not finished. Long, so a reminiscing pause stays
 * inside the turn. Applies to that pause only.
 */
export const INCOMPLETE_END_MS = 5000;
/** Speech shorter than this is "short": the speaker may only be answering. */
export const SHORT_UTTERANCE_MS = 1500;
/** Hesitant frames after the last voiced frame that count as hesitation. One transition frame does not. */
export const HESITATION_FRAMES = 2;
/** Longest turn. Matches the server's transcribe limit. */
export const MAX_UTTERANCE_MS = 60_000;

export type EndpointState = "idle" | "speaking" | "trailing-silence" | "ended";

export type EndpointEvent =
  | { type: "frame"; tMs: number; speechProb: number; rms?: number }
  | { type: "agentSpeakingStart"; tMs: number; positionMs?: number }
  | { type: "agentSpeakingStop"; tMs: number }
  /**
   * The end-of-turn model's answer for the pause that the last endCandidate asked about. Ignored unless that pause
   * is still open. complete ends the turn now; incomplete keeps it open for INCOMPLETE_END_MS of silence.
   */
  | { type: "turnVerdict"; tMs: number; complete: boolean };

export type EndpointOutput =
  /** A user turn has started. startMs is the first voiced frame, for pre-roll. */
  | { type: "speechStart"; tMs: number; startMs: number }
  /** The user spoke over the memorial's voice. agentPositionMs is where that voice had got to. */
  | { type: "bargeIn"; tMs: number; startMs: number; agentPositionMs: number }
  /** Possible interruption: lower the memorial's voice now. Followed by bargeIn or bargeInCleared. */
  | { type: "bargeInDuck"; tMs: number; startMs: number }
  /** The possible interruption ended before it was confirmed (a backchannel): restore the memorial's voice. */
  | { type: "bargeInCleared"; tMs: number }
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
export type TurnEndReason = "silence" | "max_length" | "model";

type Run = { startMs: number; lastMs: number; frames: number; gaps: number; ducked: boolean };

type Verdict = "complete" | "incomplete" | null;

export class Endpointer {
  private state: EndpointState = "idle";
  private agentSpeaking = false;
  private agentStartMs = 0;
  private agentBaseMs = 0;
  /** Voiced frames that may still become a turn. */
  private run: Run | null = null;
  private turnStartMs = 0;
  private lastVoicedMs = 0;
  private voicedFrames = 0;
  /** Hesitant frames since the last voiced frame. */
  private hoverFrames = 0;
  /** The current pause has reached CANDIDATE_MS and asked for a verdict. Reset when speech resumes. */
  private candidateSent = false;
  /** The verdict for the current pause, if one arrived while the pause was open. */
  private verdict: Verdict = null;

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
    if (event.type === "turnVerdict") return this.verdictFor(event.tMs, event.complete);
    return this.frame(event.tMs, event.speechProb, event.rms);
  }

  /**
   * Applies a verdict only to an open pause that asked for one. A verdict that arrives after the turn ended, after the
   * speaker resumed, or for a pause that never asked is ignored, so the fixed windows stay the fallback.
   */
  private verdictFor(tMs: number, complete: boolean): EndpointOutput[] {
    if (this.state !== "trailing-silence" || !this.candidateSent || this.verdict !== null) return [];
    if (complete) return this.finish(Math.max(tMs, this.lastVoicedMs), "model");
    this.verdict = "incomplete";
    return [];
  }

  private frame(tMs: number, prob: number, rms: number | undefined): EndpointOutput[] {
    const voiced = prob >= SPEECH_PROB;
    const hover = !voiced && prob >= HOVER_PROB;
    if (this.state === "ended") this.state = "idle";
    return this.state === "idle" ? this.idleFrame(tMs, voiced, rms) : this.turnFrame(tMs, voiced, hover);
  }

  private idleFrame(tMs: number, voiced: boolean, rms: number | undefined): EndpointOutput[] {
    // While idle, quiet ambient hum cannot open a turn; while the memorial speaks, residual echo cannot interrupt.
    const floor = this.agentSpeaking ? BARGE_IN_RMS_FLOOR : ONSET_RMS_FLOOR;
    const counts = voiced && (rms === undefined || rms >= floor);
    if (!counts) {
      // A short dip inside an interruption run is tolerated; the VAD drops single frames mid-word.
      if (this.run && this.agentSpeaking && this.run.gaps < BARGE_IN_GAP_FRAMES) {
        this.run.gaps += 1;
        return [];
      }
      // An unconfirmed run that breaks is noise or a backchannel: a cough, "mm", a door.
      const cleared: EndpointOutput[] = this.run?.ducked ? [{ type: "bargeInCleared", tMs }] : [];
      this.run = null;
      return cleared;
    }
    if (!this.run) this.run = { startMs: tMs, lastMs: tMs, frames: 0, gaps: 0, ducked: false };
    this.run.lastMs = tMs;
    this.run.frames += 1;
    this.run.gaps = 0;
    if (this.agentSpeaking) {
      // Time held after the grace window. Speech that began inside the window counts from its end.
      const heldMs = tMs - Math.max(this.run.startMs, this.agentStartMs + BARGE_IN_GRACE_MS);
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
      this.verdict = null;
    } else {
      this.state = "trailing-silence";
      if (hover) this.hoverFrames += 1;
    }

    // The cap counts speech. Trailing silence is ended by the silence window, not by the cap.
    if (voiced && tMs - this.turnStartMs >= MAX_UTTERANCE_MS) return this.finish(tMs, "max_length");
    if (this.state !== "trailing-silence") return [];

    const silenceMs = tMs - this.lastVoicedMs;
    if (silenceMs >= this.endWindowMs()) return this.finish(tMs, "silence");
    if (!this.candidateSent && silenceMs >= CANDIDATE_MS) {
      this.candidateSent = true;
      return [{ type: "endCandidate", tMs, startMs: this.turnStartMs, endMs: this.lastVoicedMs }];
    }
    return [];
  }

  /**
   * Silence that ends the turn now. A model "incomplete" verdict holds the pause open for INCOMPLETE_END_MS. Otherwise
   * the fixed window applies: stretched for a short answer or when the speaker hesitated.
   */
  private endWindowMs(): number {
    if (this.verdict === "incomplete") return INCOMPLETE_END_MS;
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
    this.verdict = null;
    if (blip) return [{ type: "turnDropped", tMs, startMs, reason: "blip" }];
    return [{ type: "turnEnded", tMs, startMs, endMs: this.lastVoicedMs, speechMs, reason }];
  }
}

export function createEndpointer(): Endpointer {
  return new Endpointer();
}

