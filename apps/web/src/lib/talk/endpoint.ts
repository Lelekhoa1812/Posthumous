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
/** Voiced time needed to interrupt the memorial's voice. Shorter sounds are backchannels. */
export const BARGE_IN_MS = 300;
/** A voiced run shorter than this with fewer than BLIP_FRAMES voiced frames is a blip (cough, "mm"). */
export const BLIP_MS = 250;
export const BLIP_FRAMES = 2;
/**
 * Silence that ends a turn. People reminiscing pause mid-thought; 1.5 s keeps most of those inside the turn while a
 * finished question still feels answered promptly. A learned end-of-turn model (mission C4) should replace the fixed
 * window.
 */
export const SILENCE_END_MS = 1500;
/** Silence that ends a turn when the utterance is short or the speaker was hesitating ("so... um..."). */
export const HESITANT_END_MS = 2800;
/** Speech shorter than this is "short": the speaker may only be answering. */
export const SHORT_UTTERANCE_MS = 1500;
/** Hesitant frames after the last voiced frame that count as hesitation. One transition frame does not. */
export const HESITATION_FRAMES = 2;
/** Longest turn. Matches the server's transcribe limit. */
export const MAX_UTTERANCE_MS = 60_000;

export type EndpointState = "idle" | "speaking" | "trailing-silence" | "ended";

export type EndpointEvent =
  | { type: "frame"; tMs: number; speechProb: number }
  | { type: "agentSpeakingStart"; tMs: number; positionMs?: number }
  | { type: "agentSpeakingStop"; tMs: number };

export type EndpointOutput =
  /** A user turn has started. startMs is the first voiced frame, for pre-roll. */
  | { type: "speechStart"; tMs: number; startMs: number }
  /** The user spoke over the memorial's voice. agentPositionMs is where that voice had got to. */
  | { type: "bargeIn"; tMs: number; startMs: number; agentPositionMs: number }
  /** A user turn is complete. endMs is the last voiced frame. */
  | { type: "turnEnded"; tMs: number; startMs: number; endMs: number; speechMs: number; reason: "silence" | "max_length" }
  /** A turn finished but was too small to be speech. Nothing should be sent. */
  | { type: "turnDropped"; tMs: number; startMs: number; reason: "blip" };

type Run = { startMs: number; lastMs: number; frames: number };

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
      return [];
    }
    return this.frame(event.tMs, event.speechProb);
  }

  private frame(tMs: number, prob: number): EndpointOutput[] {
    const voiced = prob >= SPEECH_PROB;
    const hover = !voiced && prob >= HOVER_PROB;
    if (this.state === "ended") this.state = "idle";
    return this.state === "idle" ? this.idleFrame(tMs, voiced) : this.turnFrame(tMs, voiced, hover);
  }

  private idleFrame(tMs: number, voiced: boolean): EndpointOutput[] {
    if (!voiced) {
      // An unconfirmed run that breaks is noise: a cough, "mm", or a door.
      this.run = null;
      return [];
    }
    if (!this.run) this.run = { startMs: tMs, lastMs: tMs, frames: 0 };
    this.run.lastMs = tMs;
    this.run.frames += 1;
    // While the memorial is speaking, only a longer sound counts. Shorter sounds are backchannels.
    const needMs = this.agentSpeaking ? BARGE_IN_MS : ONSET_MS;
    if (tMs - this.run.startMs < needMs) return [];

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
    } else {
      this.state = "trailing-silence";
      if (hover) this.hoverFrames += 1;
    }

    // The cap counts speech. Trailing silence is ended by the silence window, not by the cap.
    if (voiced && tMs - this.turnStartMs >= MAX_UTTERANCE_MS) return this.finish(tMs, "max_length");
    if (this.state === "trailing-silence" && tMs - this.lastVoicedMs >= this.endWindowMs()) {
      return this.finish(tMs, "silence");
    }
    return [];
  }

  /** Silence that ends the turn now. Stretched for a short answer or when the speaker hesitated. */
  private endWindowMs(): number {
    const short = this.lastVoicedMs - this.turnStartMs < SHORT_UTTERANCE_MS;
    const hesitant = this.hoverFrames >= HESITATION_FRAMES;
    return short || hesitant ? HESITANT_END_MS : SILENCE_END_MS;
  }

  private finish(tMs: number, reason: "silence" | "max_length"): EndpointOutput[] {
    const startMs = this.turnStartMs;
    const speechMs = this.lastVoicedMs - startMs;
    const blip = speechMs < BLIP_MS && this.voicedFrames < BLIP_FRAMES;
    this.state = "ended";
    this.hoverFrames = 0;
    this.voicedFrames = 0;
    if (blip) return [{ type: "turnDropped", tMs, startMs, reason: "blip" }];
    return [{ type: "turnEnded", tMs, startMs, endMs: this.lastVoicedMs, speechMs, reason }];
  }
}

export function createEndpointer(): Endpointer {
  return new Endpointer();
}

