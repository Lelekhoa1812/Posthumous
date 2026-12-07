/**
 * Streaming PCM WAV player backed by a zero-GC AudioWorklet ring buffer (`pcm-stream-worklet.js`).
 *
 * Pure parsing, Int16 LE decoding, resampling and playback-time accounting helpers live alongside
 * the browser player so they can be verified directly in Node unit tests without a DOM or AudioContext.
 *
 * Provenance invariant (ADR 0007): `parseStreamingWavHeader` refuses any stream that reaches the `data`
 * chunk without a verified `LIST/INFO` AI provenance disclosure (`ICMT` containing `AI_REPRESENTATION`
 * and a non-empty `ISFT` generator tag). Unlabelled synthetic audio is never decoded or played.
 */

export const PCM_WORKLET_URL = "/audio/pcm-stream-worklet.js";
export const PCM_WORKLET_PROCESSOR_NAME = "pcm-stream-processor";
export const PCM_DEFAULT_SAMPLE_RATE = 24_000;
export const MAX_WAV_HEADER_BYTES = 65_536;
/** Max Float32 samples transferred per worklet push so backpressure stays fine-grained and bounded. */
export const PCM_PUSH_CHUNK_SAMPLES = 4_096;
/** Pause stream reads once in-flight worklet buffer exceeds 75% of ring capacity (zero dropped samples). */
export const PCM_BACKPRESSURE_HIGH_WATER_RATIO = 0.75;

const WORKLET_DEFAULT_CAPACITY_SECONDS = 15;
const WORKLET_MAX_CAPACITY_SECONDS = 30;
const WORKLET_MIN_CAPACITY_FLOOR_SAMPLES = 1_024;
const WORKLET_MIN_DEFAULT_CAPACITY_SAMPLES = 24_000 * WORKLET_DEFAULT_CAPACITY_SECONDS;
const WORKLET_MAX_CAPACITY_HARD_SAMPLES = 96_000 * WORKLET_MAX_CAPACITY_SECONDS;

function effectiveWorkletCapacity(sampleRate: number, requested?: number): number {
  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : PCM_DEFAULT_SAMPLE_RATE;
  const maxCap = Math.min(
    WORKLET_MAX_CAPACITY_HARD_SAMPLES,
    Math.max(WORKLET_MIN_DEFAULT_CAPACITY_SAMPLES * 2, Math.round(sr * WORKLET_MAX_CAPACITY_SECONDS)),
  );
  const defaultCap = Math.min(
    maxCap,
    Math.max(WORKLET_MIN_DEFAULT_CAPACITY_SAMPLES, Math.round(sr * WORKLET_DEFAULT_CAPACITY_SECONDS)),
  );
  if (typeof requested === "number" && Number.isFinite(requested) && requested >= WORKLET_MIN_CAPACITY_FLOOR_SAMPLES) {
    return Math.min(maxCap, Math.floor(requested));
  }
  return defaultCap;
}

/** Smooth ducking transition window (ms). `setTargetAtTime` reaches ~95% of target in 3 time constants. */
export const DUCK_RAMP_MS = 60;
export const DUCK_TIME_CONSTANT_S = DUCK_RAMP_MS / 3_000;
/** Anti-click linear fade-out window on barge-in before flushing the worklet ring buffer (ms). */
export const BARGE_IN_FADE_MS = 15;
/** Bounded wait for Safari/iOS AudioContext.resume() before failing over to fallback playback (ms). */
export const AUDIO_CONTEXT_RESUME_TIMEOUT_MS = 1_000;

/**
 * Returns `true` on platforms (Android and Firefox/Gecko) where direct Web Audio output to
 * `AudioContext.destination` bypasses hardware echo cancellation unless routed through
 * `MediaStreamAudioDestinationNode -> <audio>`. Returns `false` on desktop Chrome/Safari
 * (and SSR/non-browser environments) where direct `AudioWorklet -> destination` gives lowest latency.
 */
export function shouldUseMediaStreamAec(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (!ua) return false;
  return /\bandroid\b/i.test(ua) || /\bfirefox\//i.test(ua);
}

const AI_DISCLOSURE_MARKER = "AI_REPRESENTATION";
const PLACEHOLDER_SIZE_FLOOR = 0xffff_0000;
const HEADER_TEXT_DECODER = new TextDecoder("utf-8");

export type StreamingWavProvenance = {
  icmt: string;
  isft: string;
};

export type StreamingWavHeader = {
  sampleRate: number;
  channels: 1 | 2;
  bitsPerSample: 16;
  blockAlign: number;
  /** Byte offset in the stream where raw Int16 LE PCM sample data begins. */
  dataOffset: number;
  /** Declared data chunk byte length (`0xFFFFFFFF` for an unfinalised streaming WAV). */
  dataSize: number;
  provenance: StreamingWavProvenance;
};

export type StreamingWavHeaderErrorReason =
  | "not_riff"
  | "not_wave"
  | "unsupported_format"
  | "missing_fmt"
  | "missing_ai_provenance"
  | "header_too_large";

export type StreamingWavHeaderParseResult =
  | { status: "need_more" }
  | { status: "ok"; header: StreamingWavHeader }
  | { status: "error"; reason: StreamingWavHeaderErrorReason };

function readFourCc(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function readU16Le(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)) >>> 0;
}

function readU32Le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

/**
 * Parses a streaming or finalised RIFF/WAVE header incrementally from accumulated leading bytes.
 *
 * Returns `need_more` while the header is still arriving across network chunks, `ok` as soon as
 * `fmt `, verified `LIST/INFO` AI provenance, and the `data` chunk header are present, or `error`
 * immediately on invalid containers or missing AI provenance.
 */
export function parseStreamingWavHeader(bytes: Uint8Array): StreamingWavHeaderParseResult {
  if (bytes.byteLength >= 4 && readFourCc(bytes, 0) !== "RIFF") {
    return { status: "error", reason: "not_riff" };
  }
  if (bytes.byteLength < 12) {
    return { status: "need_more" };
  }
  if (readFourCc(bytes, 8) !== "WAVE") {
    return { status: "error", reason: "not_wave" };
  }

  let fmt: { sampleRate: number; channels: 1 | 2; bitsPerSample: 16; blockAlign: number } | null = null;
  let provenance: StreamingWavProvenance | null = null;

  let pos = 12;
  while (pos < bytes.byteLength) {
    if (pos + 8 > bytes.byteLength) {
      if (bytes.byteLength > MAX_WAV_HEADER_BYTES) {
        return { status: "error", reason: "header_too_large" };
      }
      return { status: "need_more" };
    }

    const id = readFourCc(bytes, pos);
    const size = readU32Le(bytes, pos + 4);
    const bodyStart = pos + 8;

    if (id === "data") {
      if (!fmt) return { status: "error", reason: "missing_fmt" };
      if (!provenance) return { status: "error", reason: "missing_ai_provenance" };
      return {
        status: "ok",
        header: {
          ...fmt,
          dataOffset: bodyStart,
          dataSize: size,
          provenance,
        },
      };
    }

    if (size >= PLACEHOLDER_SIZE_FLOOR) {
      return { status: "error", reason: "unsupported_format" };
    }

    const paddedSize = size + (size % 2);
    const chunkEnd = bodyStart + paddedSize;
    if (chunkEnd > MAX_WAV_HEADER_BYTES) {
      return { status: "error", reason: "header_too_large" };
    }
    if (chunkEnd > bytes.byteLength) {
      return { status: "need_more" };
    }

    if (id === "fmt ") {
      if (size < 16) return { status: "error", reason: "unsupported_format" };
      const audioFormat = readU16Le(bytes, bodyStart);
      const channels = readU16Le(bytes, bodyStart + 2);
      const sampleRate = readU32Le(bytes, bodyStart + 4);
      const blockAlign = readU16Le(bytes, bodyStart + 12);
      const bitsPerSample = readU16Le(bytes, bodyStart + 14);

      if (
        audioFormat !== 1 ||
        bitsPerSample !== 16 ||
        (channels !== 1 && channels !== 2) ||
        sampleRate < 8_000 ||
        sampleRate > 96_000 ||
        blockAlign !== channels * 2
      ) {
        return { status: "error", reason: "unsupported_format" };
      }
      fmt = {
        sampleRate,
        channels,
        bitsPerSample: 16,
        blockAlign,
      };
    } else if (id === "LIST" && size >= 4 && readFourCc(bytes, bodyStart) === "INFO") {
      const listEnd = bodyStart + size;
      let subPos = bodyStart + 4;
      const tags: Record<string, string> = {};
      while (subPos + 8 <= listEnd) {
        const subId = readFourCc(bytes, subPos);
        const subSize = readU32Le(bytes, subPos + 4);
        const subStart = subPos + 8;
        const subEnd = subStart + subSize;
        if (subEnd > listEnd) break;
        tags[subId] = HEADER_TEXT_DECODER.decode(bytes.subarray(subStart, subEnd)).replace(/\0+$/, "");
        subPos = subEnd + (subSize % 2);
      }
      const icmt = tags.ICMT?.trim() ?? "";
      const isft = tags.ISFT?.trim() ?? "";
      if (icmt.includes(AI_DISCLOSURE_MARKER) && isft.length > 0) {
        provenance = { icmt, isft };
      }
    }

    pos = chunkEnd;
  }

  if (bytes.byteLength > MAX_WAV_HEADER_BYTES) {
    return { status: "error", reason: "header_too_large" };
  }
  return { status: "need_more" };
}

/**
 * Stateful Int16 LE PCM to mono Float32Array converter.
 * Safely carries odd or partial-frame trailing bytes across arbitrarily split network chunks.
 */
export class PcmInt16Decoder {
  private carry: Uint8Array = new Uint8Array(0);
  private readonly channels: 1 | 2;
  private readonly frameBytes: number;

  constructor(channels: 1 | 2 = 1) {
    this.channels = channels;
    this.frameBytes = channels * 2;
  }

  /** Converts an incoming byte chunk into normalised mono Float32 samples in [-1, 1]. */
  decode(chunk: Uint8Array): Float32Array {
    if (chunk.byteLength === 0) return new Float32Array(0);

    let input: Uint8Array;
    if (this.carry.byteLength > 0) {
      input = new Uint8Array(this.carry.byteLength + chunk.byteLength);
      input.set(this.carry, 0);
      input.set(chunk, this.carry.byteLength);
      this.carry = new Uint8Array(0);
    } else {
      input = chunk;
    }

    const frames = Math.floor(input.byteLength / this.frameBytes);
    const consumed = frames * this.frameBytes;
    const remainder = input.byteLength - consumed;
    if (remainder > 0) {
      this.carry = input.slice(consumed);
    }
    if (frames === 0) return new Float32Array(0);

    const out = new Float32Array(frames);
    const view = new DataView(input.buffer, input.byteOffset, consumed);
    const scale = 1 / 32768;

    if (this.channels === 1) {
      for (let i = 0; i < frames; i += 1) {
        out[i] = view.getInt16(i * 2, true) * scale;
      }
    } else {
      for (let i = 0; i < frames; i += 1) {
        const left = view.getInt16(i * 4, true);
        const right = view.getInt16(i * 4 + 2, true);
        out[i] = (left + right) * 0.5 * scale;
      }
    }
    return out;
  }

  /** Trailing incomplete frame bytes awaiting the next chunk. */
  get pendingBytes(): number {
    return this.carry.byteLength;
  }

  reset(): void {
    this.carry = new Uint8Array(0);
  }
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Stateful phase-continuous linear resampler for mismatched WAV and AudioContext sample rates.
 *
 * Uses exact rational integer phase accumulation (`fromRate / toRate` reduced by GCD) for integer
 * sample rates so arbitrarily fragmented network chunks remain bit-for-bit phase-continuous with
 * zero cumulative floating-point drift at non-integer ratios such as 24 kHz -> 44.1 kHz.
 * Returns the input chunk unchanged when `fromRate === toRate`.
 */
export class StreamResampler {
  private readonly ratio: number;
  private readonly useExactRational: boolean;
  private readonly stepNum: number;
  private readonly stepDen: number;
  private hasPrev = false;
  private prevSample = 0;
  private phaseInt = 0;
  private phaseFracNum = 0;
  private phaseFloat = 0;

  constructor(
    readonly fromRate: number,
    readonly toRate: number,
  ) {
    if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
      throw new RangeError("StreamResampler requires finite positive sample rates");
    }
    this.ratio = fromRate / toRate;
    this.useExactRational = Number.isInteger(fromRate) && Number.isInteger(toRate);
    if (this.useExactRational) {
      const divisor = gcd(fromRate, toRate);
      this.stepNum = fromRate / divisor;
      this.stepDen = toRate / divisor;
    } else {
      this.stepNum = 1;
      this.stepDen = 1;
    }
  }

  process(input: Float32Array): Float32Array {
    if (input.length === 0 || this.fromRate === this.toRate) return input;

    // Prepend previous chunk's final sample so interpolation across chunk boundaries stays continuous.
    const startOffset = this.hasPrev ? 1 : 0;
    const len = input.length + startOffset;
    const maxIndex = len - 1;
    const prev = this.prevSample;
    const hasPrev = this.hasPrev;

    if (this.useExactRational) {
      const stepNum = this.stepNum;
      const stepDen = this.stepDen;
      let pInt = this.phaseInt;
      let pFrac = this.phaseFracNum;

      if (pInt > maxIndex || (pInt === maxIndex && pFrac > 0)) {
        this.phaseInt = pInt - maxIndex;
        this.prevSample = input[input.length - 1] ?? 0;
        this.hasPrev = true;
        return new Float32Array(0);
      }

      const startNum = pInt * stepDen + pFrac;
      const maxNum = maxIndex * stepDen;
      const count = Math.floor((maxNum - startNum) / stepNum) + 1;
      const out = new Float32Array(count);
      const invStepDen = 1 / stepDen;

      for (let written = 0; written < count; written += 1) {
        const s0 = hasPrev && pInt === 0 ? prev : (input[pInt - startOffset] ?? 0);
        if (pFrac === 0) {
          out[written] = s0;
        } else {
          const i1 = pInt + 1;
          const s1 = hasPrev && i1 === 0 ? prev : (input[i1 - startOffset] ?? 0);
          out[written] = s0 + (s1 - s0) * (pFrac * invStepDen);
        }

        const nextFrac = pFrac + stepNum;
        if (nextFrac >= stepDen) {
          pInt += Math.floor(nextFrac / stepDen);
          pFrac = nextFrac % stepDen;
        } else {
          pFrac = nextFrac;
        }
      }

      // Shift phase relative to the next chunk (where current final sample becomes index 0).
      this.phaseInt = pInt - maxIndex;
      this.phaseFracNum = pFrac;
      this.prevSample = input[input.length - 1] ?? 0;
      this.hasPrev = true;
      return out;
    }

    const startPhase = this.phaseFloat;
    if (startPhase > maxIndex) {
      this.phaseFloat = startPhase - maxIndex;
      this.prevSample = input[input.length - 1] ?? 0;
      this.hasPrev = true;
      return new Float32Array(0);
    }

    const estimated = Math.max(0, Math.floor((maxIndex - startPhase) / this.ratio) + 2);
    const out = new Float32Array(estimated);
    let written = 0;
    let pos = startPhase;

    while (pos <= maxIndex && written < out.length) {
      const i0 = Math.floor(pos);
      const i1 = Math.min(maxIndex, i0 + 1);
      const frac = pos - i0;
      const s0 = hasPrev && i0 === 0 ? prev : (input[i0 - startOffset] ?? 0);
      const s1 = hasPrev && i1 === 0 ? prev : (input[i1 - startOffset] ?? 0);
      out[written] = s0 + (s1 - s0) * frac;
      written += 1;
      pos = startPhase + written * this.ratio;
    }

    this.phaseFloat = pos - maxIndex;
    this.prevSample = input[input.length - 1] ?? 0;
    this.hasPrev = true;
    return written === out.length ? out : out.subarray(0, written).slice();
  }

  reset(): void {
    this.hasPrev = false;
    this.prevSample = 0;
    this.phaseInt = 0;
    this.phaseFracNum = 0;
    this.phaseFloat = 0;
  }
}

/** Converts played sample count at a given sample rate to exact elapsed milliseconds. */
export function computePlayedMs(playedSamples: number, sampleRate: number): number {
  if (!Number.isFinite(playedSamples) || playedSamples <= 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return 0;
  }
  return (playedSamples / sampleRate) * 1000;
}

/**
 * Tracks exact playback position in milliseconds from worklet `playedSamples` reports,
 * with bounded clock interpolation between ~50 ms progress ticks so barge-in timestamps
 * stay accurate without ever overshooting pushed audio.
 */
export class PlayedTimeTracker {
  private pushedSamples = 0;
  private reportedSamples = 0;
  private lastReportNowMs = 0;
  private playing = false;
  private paused = false;

  constructor(private sampleRate: number) {}

  reset(sampleRate?: number): void {
    if (sampleRate !== undefined && sampleRate > 0) this.sampleRate = sampleRate;
    this.pushedSamples = 0;
    this.reportedSamples = 0;
    this.lastReportNowMs = 0;
    this.playing = false;
    this.paused = false;
  }

  onPush(sampleCount: number, nowMs: number): void {
    if (sampleCount <= 0) return;
    if (!this.playing && !this.paused) {
      this.playing = true;
      this.lastReportNowMs = nowMs;
    }
    this.pushedSamples += sampleCount;
  }

  onWorkletProgress(playedSamples: number, nowMs: number): void {
    this.reportedSamples = Math.max(this.reportedSamples, playedSamples);
    if (!this.paused) {
      this.lastReportNowMs = nowMs;
    }
  }

  /** Freezes playback-time interpolation at the exact pause millisecond during a backchannel hold. */
  onPause(nowMs: number): number {
    const frozenMs = this.currentPlayedMs(nowMs);
    if (this.sampleRate > 0) {
      const frozenSamples = Math.min(this.pushedSamples, Math.round((frozenMs / 1000) * this.sampleRate));
      this.reportedSamples = Math.max(this.reportedSamples, frozenSamples);
    }
    this.playing = false;
    this.paused = true;
    this.lastReportNowMs = nowMs;
    return frozenMs;
  }

  /** Resumes playback-time interpolation from the frozen hold position without jumping across the hold gap. */
  onResume(nowMs: number): void {
    if (!this.paused) return;
    this.paused = false;
    this.playing = this.pushedSamples > 0;
    this.lastReportNowMs = nowMs;
  }

  onStop(finalPlayedSamples?: number): number {
    if (finalPlayedSamples !== undefined) {
      this.reportedSamples = Math.max(this.reportedSamples, finalPlayedSamples);
    }
    this.playing = false;
    this.paused = false;
    return this.currentPlayedMs(this.lastReportNowMs);
  }

  currentPlayedMs(nowMs: number): number {
    const baseMs = computePlayedMs(this.reportedSamples, this.sampleRate);
    if (!this.playing || this.paused) return Math.round(baseMs);
    const maxMs = computePlayedMs(this.pushedSamples, this.sampleRate);
    const deltaMs = Math.max(0, nowMs - this.lastReportNowMs);
    return Math.round(Math.min(maxMs, baseMs + deltaMs));
  }

  get totalPushedMs(): number {
    return Math.round(computePlayedMs(this.pushedSamples, this.sampleRate));
  }
}

export class PcmStreamPlayerError extends Error {
  constructor(
    public readonly reason: StreamingWavHeaderErrorReason | "worklet_unavailable" | "context_suspended" | "disposed",
    message: string,
  ) {
    super(message);
    this.name = "PcmStreamPlayerError";
  }
}

export type PcmStreamPlayerOptions = {
  /** Reuse an existing AudioContext; otherwise the player creates and owns a 24 kHz context. */
  audioContext?: AudioContext;
  /** Route audio through `MediaStreamAudioDestinationNode -> <audio>` for Android/Firefox AEC compatibility. */
  useMediaStreamAec?: boolean;
  /** Override the AudioWorklet module URL (defaults to `/audio/pcm-stream-worklet.js`). */
  workletUrl?: string;
  /** Ring buffer capacity in samples (defaults to 15 s in the worklet). */
  capacitySamples?: number;
};

export type PcmStreamPlayOptions = {
  signal?: AbortSignal;
  onHeader?: (header: StreamingWavHeader) => void;
  onFirstAudio?: () => void;
};

export type PcmStreamPlayResult = {
  playedMs: number;
  durationMs: number;
  header: StreamingWavHeader;
  aborted: boolean;
  underrunCount: number;
  droppedSamples: number;
};

type WorkletMessage =
  | { type: "progress"; playedSamples: number; bufferedSamples: number; underrunCount: number; droppedSamples?: number }
  | { type: "ended"; playedSamples: number; underrunCount: number; droppedSamples?: number }
  | { type: "flushed"; playedSamples: number; underrunCount?: number; droppedSamples?: number }
  | { type: "paused"; playedSamples: number; bufferedSamples: number; underrunCount?: number; droppedSamples?: number }
  | { type: "resumed"; playedSamples: number; bufferedSamples: number; underrunCount?: number; droppedSamples?: number };

const loadedWorkletContexts = new WeakSet<BaseAudioContext>();

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.byteLength === 0) return b;
  if (b.byteLength === 0) return a;
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

function monotonicNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}

/**
 * Browser AudioWorklet PCM stream player:
 * `AudioWorkletNode -> GainNode -> destination` (or `MediaStreamAudioDestinationNode -> <audio>`
 * when `useMediaStreamAec` is enabled for Android/Firefox hardware echo cancellation).
 */
export class PcmStreamPlayer {
  private readonly ctx: AudioContext;
  private readonly ownsContext: boolean;
  private readonly workletNode: AudioWorkletNode;
  private readonly gainNode: GainNode;
  private readonly mediaDest: MediaStreamAudioDestinationNode | null;
  private readonly audioEl: HTMLAudioElement | null;
  private readonly tracker: PlayedTimeTracker;
  private readonly ringCapacity: number;
  private readonly onContextStateChange: () => void;

  private disposed = false;
  private held = false;
  private activeAbort: AbortController | null = null;
  private activeFinish: ((result: { aborted: boolean; underrunCount: number; droppedSamples: number }) => void) | null = null;
  private activeDecoder: PcmInt16Decoder | null = null;
  private activeResampler: StreamResampler | null = null;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private fadeResolve: (() => void) | null = null;
  private lastUnderrunCount = 0;
  private lastDroppedSamples = 0;
  private streamPushedSamples = 0;
  private streamReportedSamples = 0;
  private backpressureWaiters = new Set<() => void>();

  private constructor(
    ctx: AudioContext,
    ownsContext: boolean,
    workletNode: AudioWorkletNode,
    gainNode: GainNode,
    mediaDest: MediaStreamAudioDestinationNode | null,
    audioEl: HTMLAudioElement | null,
    ringCapacity: number,
  ) {
    this.ctx = ctx;
    this.ownsContext = ownsContext;
    this.workletNode = workletNode;
    this.gainNode = gainNode;
    this.mediaDest = mediaDest;
    this.audioEl = audioEl;
    this.ringCapacity = ringCapacity;
    this.tracker = new PlayedTimeTracker(ctx.sampleRate);

    this.onContextStateChange = () => {
      if (this.disposed) return;
      const state = this.ctx.state as string;
      if (state === "interrupted" && this.activeFinish !== null && !this.held) {
        void this.ctx.resume().catch(() => undefined);
      }
    };
    if (typeof this.ctx.addEventListener === "function") {
      this.ctx.addEventListener("statechange", this.onContextStateChange);
    }

    this.workletNode.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "progress") {
        this.lastUnderrunCount = msg.underrunCount;
        if (typeof msg.droppedSamples === "number") this.lastDroppedSamples = msg.droppedSamples;
        this.streamReportedSamples = Math.max(this.streamReportedSamples, msg.playedSamples);
        this.tracker.onWorkletProgress(msg.playedSamples, monotonicNowMs());
        this.notifyBackpressure();
      } else if (msg.type === "ended") {
        this.held = false;
        this.clearFadeTimer();
        this.lastUnderrunCount = msg.underrunCount;
        if (typeof msg.droppedSamples === "number") this.lastDroppedSamples = msg.droppedSamples;
        this.streamReportedSamples = Math.max(this.streamReportedSamples, msg.playedSamples);
        this.tracker.onStop(msg.playedSamples);
        this.notifyBackpressure();
        const finish = this.activeFinish;
        this.activeFinish = null;
        finish?.({
          aborted: false,
          underrunCount: msg.underrunCount,
          droppedSamples: this.lastDroppedSamples,
        });
      } else if (msg.type === "flushed") {
        if (typeof msg.underrunCount === "number") {
          this.lastUnderrunCount = msg.underrunCount;
        }
        if (typeof msg.droppedSamples === "number") {
          this.lastDroppedSamples = msg.droppedSamples;
        }
        this.tracker.onStop(msg.playedSamples);
        this.notifyBackpressure();
      } else if (msg.type === "paused" || msg.type === "resumed") {
        if (typeof msg.playedSamples === "number") {
          this.streamReportedSamples = Math.max(this.streamReportedSamples, msg.playedSamples);
          this.tracker.onWorkletProgress(msg.playedSamples, monotonicNowMs());
        }
        if (msg.type === "resumed") {
          this.notifyBackpressure();
        }
      }
    };
  }

  /** Initialises the AudioContext, loads the worklet module once per context, and wires the output graph. */
  static async create(options: PcmStreamPlayerOptions = {}): Promise<PcmStreamPlayer> {
    const AudioCtxCtor =
      typeof AudioContext !== "undefined"
        ? AudioContext
        : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor || typeof AudioWorkletNode === "undefined") {
      throw new PcmStreamPlayerError("worklet_unavailable", "AudioWorklet is not supported in this environment");
    }

    const ownsContext = !options.audioContext;
    let ctx: AudioContext;
    if (options.audioContext) {
      ctx = options.audioContext;
    } else {
      // Safari/iOS hardware may reject a custom 24 kHz rate; fall back to the native output rate and resample.
      try {
        ctx = new AudioCtxCtor({ sampleRate: PCM_DEFAULT_SAMPLE_RATE });
      } catch {
        ctx = new AudioCtxCtor();
      }
    }
    if (!ctx.audioWorklet) {
      if (ownsContext) await ctx.close().catch(() => undefined);
      throw new PcmStreamPlayerError("worklet_unavailable", "AudioContext.audioWorklet is unavailable");
    }

    const workletUrl = options.workletUrl ?? PCM_WORKLET_URL;
    if (!loadedWorkletContexts.has(ctx)) {
      await ctx.audioWorklet.addModule(workletUrl);
      loadedWorkletContexts.add(ctx);
    }

    const workletNode = new AudioWorkletNode(ctx, PCM_WORKLET_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: options.capacitySamples ? { capacitySamples: options.capacitySamples } : undefined,
    });
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(1, ctx.currentTime);
    workletNode.connect(gainNode);

    let mediaDest: MediaStreamAudioDestinationNode | null = null;
    let audioEl: HTMLAudioElement | null = null;

    if (
      options.useMediaStreamAec &&
      typeof document !== "undefined" &&
      typeof ctx.createMediaStreamDestination === "function"
    ) {
      mediaDest = ctx.createMediaStreamDestination();
      gainNode.connect(mediaDest);
      audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      audioEl.setAttribute("playsinline", "true");
      audioEl.srcObject = mediaDest.stream;
      void audioEl.play().catch(() => undefined);
    } else {
      gainNode.connect(ctx.destination);
    }

    const ringCapacity = effectiveWorkletCapacity(ctx.sampleRate, options.capacitySamples);
    return new PcmStreamPlayer(ctx, ownsContext, workletNode, gainNode, mediaDest, audioEl, ringCapacity);
  }

  private notifyBackpressure(): void {
    if (this.backpressureWaiters.size === 0) return;
    const waiters = [...this.backpressureWaiters];
    this.backpressureWaiters.clear();
    for (const wake of waiters) wake();
  }

  private waitForBackpressure(signal: AbortSignal): Promise<void> {
    if (signal.aborted || this.disposed) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const wake = () => {
        signal.removeEventListener("abort", wake);
        this.backpressureWaiters.delete(wake);
        resolve();
      };
      this.backpressureWaiters.add(wake);
      signal.addEventListener("abort", wake, { once: true });
    });
  }

  /**
   * Ensures the AEC `<audio>` element actually starts playing (bounded wait) so Android/Firefox
   * autoplay restrictions surface cleanly as `context_suspended` instead of playing silence.
   */
  private async ensureAudioElementPlaying(timeoutMs = AUDIO_CONTEXT_RESUME_TIMEOUT_MS): Promise<boolean> {
    const el = this.audioEl;
    if (!el || !el.paused) return true;
    if (this.disposed) return false;

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const outcome = await Promise.race<"ok" | "timeout">([
        el.play().then(() => "ok" as const),
        new Promise<"timeout">((resolve) => {
          timer = setTimeout(() => resolve("timeout"), timeoutMs);
        }),
      ]);
      if (outcome === "ok") return !this.disposed;
      return !this.disposed && !el.paused;
    } catch {
      return false;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  /**
   * Resumes a suspended or iOS-Safari `"interrupted"` AudioContext with a bounded wait so autoplay
   * policies never hang streaming playback indefinitely.
   */
  private async ensureContextRunning(timeoutMs = AUDIO_CONTEXT_RESUME_TIMEOUT_MS): Promise<boolean> {
    const state = this.ctx.state as string;
    if (state === "running") return true;
    if (state === "closed" || this.disposed) return false;

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        this.ctx.resume(),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
    } catch {
      return false;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    return !this.disposed && (this.ctx.state as string) === "running";
  }

  private clearFadeTimer(): void {
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    const resolve = this.fadeResolve;
    this.fadeResolve = null;
    resolve?.();
  }

  /**
   * Plays a streaming RIFF/WAVE PCM body with verified `LIST/INFO` AI provenance.
   * Resolves once the worklet finishes draining the stream or playback is stopped/aborted.
   */
  async playStream(body: ReadableStream<Uint8Array>, opts: PcmStreamPlayOptions = {}): Promise<PcmStreamPlayResult> {
    if (this.disposed) {
      throw new PcmStreamPlayerError("disposed", "PcmStreamPlayer has been disposed");
    }

    // Stop any prior active stream cleanly before starting the next line or segment.
    this.stopImmediate();
    const running = await this.ensureContextRunning();
    if (!running) {
      await body.cancel().catch(() => undefined);
      if (this.disposed) {
        throw new PcmStreamPlayerError("disposed", "PcmStreamPlayer has been disposed");
      }
      throw new PcmStreamPlayerError(
        "context_suspended",
        "AudioContext remained suspended or interrupted after resume attempt",
      );
    }
    if (this.audioEl && this.audioEl.paused) {
      const audioPlaying = await this.ensureAudioElementPlaying();
      if (!audioPlaying) {
        await body.cancel().catch(() => undefined);
        if (this.disposed) {
          throw new PcmStreamPlayerError("disposed", "PcmStreamPlayer has been disposed");
        }
        throw new PcmStreamPlayerError(
          "context_suspended",
          "AEC audio element playback was blocked by browser autoplay policy",
        );
      }
    }

    this.gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
    this.gainNode.gain.setValueAtTime(1, this.ctx.currentTime);
    this.tracker.reset(this.ctx.sampleRate);
    this.lastUnderrunCount = 0;
    this.lastDroppedSamples = 0;
    this.streamPushedSamples = 0;
    this.streamReportedSamples = 0;

    const abortController = new AbortController();
    this.activeAbort = abortController;
    const onExternalAbort = () => {
      void this.bargeInStop();
    };
    if (opts.signal) {
      if (opts.signal.aborted) {
        abortController.abort();
      } else {
        opts.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const reader = body.getReader();
    let readerSettled = false;
    const onInternalAbort = () => {
      // Defer cancel by one microtask so callers that synchronously close an upstream controller
      // immediately after `stopImmediate()` succeed, while open streams still unblock promptly.
      queueMicrotask(() => {
        if (!readerSettled) {
          void reader.cancel().catch(() => undefined);
        }
      });
    };
    abortController.signal.addEventListener("abort", onInternalAbort, { once: true });
    if (abortController.signal.aborted) {
      onInternalAbort();
    }
    let headerBuf: Uint8Array = new Uint8Array(0);
    let header: StreamingWavHeader | null = null;
    let decoder: PcmInt16Decoder | null = null;
    let resampler: StreamResampler | null = null;
    let firstAudioEmitted = false;
    let aborted = false;

    const drainPromise = new Promise<{ aborted: boolean; underrunCount: number; droppedSamples: number }>((resolve) => {
      this.activeFinish = resolve;
    });

    const maxSliceSamples = Math.min(
      PCM_PUSH_CHUNK_SAMPLES,
      Math.max(128, Math.floor(this.ringCapacity * 0.25)),
    );
    const highWaterSamples = Math.floor(this.ringCapacity * PCM_BACKPRESSURE_HIGH_WATER_RATIO);

    const pushPcmBytes = async (pcmBytes: Uint8Array): Promise<void> => {
      if (!decoder || !resampler || pcmBytes.byteLength === 0) return;
      const decoded = decoder.decode(pcmBytes);
      if (decoded.length === 0) return;
      const ready = resampler.process(decoded);
      if (ready.length === 0) return;

      let offset = 0;
      while (offset < ready.length && !abortController.signal.aborted && !this.disposed) {
        const end = Math.min(ready.length, offset + maxSliceSamples);
        const sliceLen = end - offset;

        // Apply worklet backpressure whenever buffered-but-unplayed samples exceed 75% of ring capacity
        // so 15 s+ cached or streamed segments drop zero samples.
        while (
          !abortController.signal.aborted &&
          !this.disposed &&
          this.streamPushedSamples > this.streamReportedSamples &&
          this.streamPushedSamples - this.streamReportedSamples + sliceLen > highWaterSamples
        ) {
          await this.waitForBackpressure(abortController.signal);
        }
        if (abortController.signal.aborted || this.disposed) return;

        // Ensure the buffer transferred to the worklet owns only its slice.
        const transferable =
          offset === 0 &&
          end === ready.length &&
          ready.byteOffset === 0 &&
          ready.byteLength === ready.buffer.byteLength
            ? ready
            : ready.slice(offset, end);
        this.streamPushedSamples += transferable.length;
        this.tracker.onPush(transferable.length, monotonicNowMs());
        this.workletNode.port.postMessage({ type: "push", samples: transferable }, [transferable.buffer]);
        if (!firstAudioEmitted) {
          firstAudioEmitted = true;
          opts.onFirstAudio?.();
        }
        offset = end;
      }
    };

    try {
      while (!abortController.signal.aborted) {
        const step = await reader.read();
        if (step.done) break;
        const chunk = step.value;
        if (!chunk || chunk.byteLength === 0) continue;

        if (!header) {
          headerBuf = concatBytes(headerBuf, chunk);
          const parsed = parseStreamingWavHeader(headerBuf);
          if (parsed.status === "need_more") continue;
          if (parsed.status === "error") {
            await reader.cancel().catch(() => undefined);
            this.activeFinish = null;
            throw new PcmStreamPlayerError(parsed.reason, `Streaming WAV rejected: ${parsed.reason}`);
          }
          header = parsed.header;
          opts.onHeader?.(header);
          decoder = new PcmInt16Decoder(header.channels);
          resampler = new StreamResampler(header.sampleRate, this.ctx.sampleRate);
          this.activeDecoder = decoder;
          this.activeResampler = resampler;

          const trailingPcm = headerBuf.subarray(header.dataOffset);
          headerBuf = new Uint8Array(0);
          if (trailingPcm.byteLength > 0) {
            await pushPcmBytes(trailingPcm);
          }
        } else {
          await pushPcmBytes(chunk);
        }
      }

      if (abortController.signal.aborted) {
        aborted = true;
        await reader.cancel().catch(() => undefined);
        const finish = this.activeFinish;
        this.activeFinish = null;
        finish?.({
          aborted: true,
          underrunCount: this.lastUnderrunCount,
          droppedSamples: this.lastDroppedSamples,
        });
      } else if (!header) {
        this.activeFinish = null;
        throw new PcmStreamPlayerError("not_riff", "Streaming WAV ended before a complete header arrived");
      } else {
        this.workletNode.port.postMessage({ type: "end" });
      }

      const drained = await drainPromise;
      aborted = aborted || drained.aborted;
      return {
        playedMs: this.tracker.currentPlayedMs(monotonicNowMs()),
        durationMs: this.tracker.totalPushedMs,
        header: header!,
        aborted,
        underrunCount: drained.underrunCount,
        droppedSamples: drained.droppedSamples,
      };
    } finally {
      readerSettled = true;
      abortController.signal.removeEventListener("abort", onInternalAbort);
      opts.signal?.removeEventListener("abort", onExternalAbort);
      if (this.activeAbort === abortController) {
        this.activeAbort = null;
      }
      if (this.activeDecoder === decoder) {
        this.activeDecoder = null;
      }
      if (this.activeResampler === resampler) {
        this.activeResampler = null;
      }
      reader.releaseLock();
    }
  }

  /** Smoothly ducks playback volume over 60 ms using exponential `setTargetAtTime`. */
  duck(targetGain = 0.15): void {
    if (this.disposed || this.held || this.ctx.state === "closed") return;
    const clamped = Math.max(0, Math.min(1, targetGain));
    const now = this.ctx.currentTime;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setTargetAtTime(clamped, now, DUCK_TIME_CONSTANT_S);
  }

  /** Smoothly restores full playback volume over 60 ms using `setTargetAtTime`. */
  unduck(): void {
    if (this.disposed || this.held || this.ctx.state === "closed") return;
    const now = this.ctx.currentTime;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setTargetAtTime(1, now, DUCK_TIME_CONSTANT_S);
  }

  /** True while active PCM playback is suspended in place waiting on a backchannel hold decision. */
  get isPausedForHold(): boolean {
    return this.held && !this.disposed;
  }

  /**
   * Freezes active PCM playback in place for a tentative backchannel or local pause hold using the
   * worklet's native `"pause"` message (preserving `readPos`/`available` and keeping `AudioContext`
   * running smoothly without OS audio-hardware suspend glitches). Call `resumeFromHold()` to continue
   * from the exact paused millisecond with zero re-fetch, or `bargeInStop()` to flush immediately.
   */
  async pauseForHold(): Promise<{ playedMs: number; paused: boolean }> {
    const currentMs = this.tracker.currentPlayedMs(monotonicNowMs());
    if (this.disposed || !this.activeFinish) {
      return { playedMs: currentMs, paused: false };
    }
    if (this.held) {
      return { playedMs: currentMs, paused: true };
    }

    this.held = true;
    const frozenMs = this.tracker.onPause(monotonicNowMs());
    this.clearFadeTimer();

    // Native worklet pause applies a click-free ~1 ms micro-fade and preserves readPos/available.
    this.workletNode.port.postMessage({ type: "pause" });

    const now = this.ctx.currentTime;
    const currentGain = this.gainNode.gain.value;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setValueAtTime(currentGain, now);
    this.gainNode.gain.linearRampToValueAtTime(0, now + BARGE_IN_FADE_MS / 1000);

    return { playedMs: frozenMs, paused: this.held && !this.disposed };
  }

  /**
   * Resumes a stream paused by `pauseForHold()` via the worklet's native `"resume"` message from the
   * exact buffered sample without flushing the ring buffer or re-fetching audio.
   */
  async resumeFromHold(): Promise<boolean> {
    if (this.disposed || !this.held) return false;
    this.held = false;
    this.clearFadeTimer();
    if (!this.activeFinish) return false;

    const running = await this.ensureContextRunning();
    if (!running || this.disposed || this.held || !this.activeFinish) return false;
    if (this.audioEl && this.audioEl.paused) {
      const audioPlaying = await this.ensureAudioElementPlaying();
      if (!audioPlaying || this.disposed || this.held || !this.activeFinish) return false;
    }

    const now = this.ctx.currentTime;
    const currentGain = this.gainNode.gain.value;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setValueAtTime(currentGain, now);
    this.gainNode.gain.linearRampToValueAtTime(1, now + BARGE_IN_FADE_MS / 1000);

    this.workletNode.port.postMessage({ type: "resume" });
    this.tracker.onResume(monotonicNowMs());
    this.notifyBackpressure();
    return true;
  }

  /**
   * Interrupts playback for user barge-in: applies a 15 ms anti-click linear fade-out (or flushes
   * immediately when already paused in a backchannel hold), flushes the worklet ring buffer,
   * restores gain for the next utterance, and returns exact `playedMs`.
   */
  async bargeInStop(): Promise<{ playedMs: number }> {
    const wasHeld = this.held;
    const playedMs = this.tracker.currentPlayedMs(monotonicNowMs());
    this.held = false;
    this.tracker.onStop();
    this.activeAbort?.abort();
    this.activeDecoder?.reset();
    this.activeDecoder = null;
    this.activeResampler?.reset();
    this.activeResampler = null;
    this.clearFadeTimer();
    this.notifyBackpressure();

    if (!this.disposed) {
      if (wasHeld) {
        // Playback was already faded/paused during hold: flush frozen ring buffer immediately (< 30 ms).
        this.workletNode.port.postMessage({ type: "flush" });
        const now = this.ctx.currentTime;
        this.gainNode.gain.cancelScheduledValues(now);
        this.gainNode.gain.setValueAtTime(1, now);
      } else {
        const now = this.ctx.currentTime;
        const currentGain = this.gainNode.gain.value;
        this.gainNode.gain.cancelScheduledValues(now);
        this.gainNode.gain.setValueAtTime(currentGain, now);
        this.gainNode.gain.linearRampToValueAtTime(0, now + BARGE_IN_FADE_MS / 1000);

        await new Promise<void>((resolve) => {
          this.fadeResolve = resolve;
          this.fadeTimer = setTimeout(() => {
            this.fadeTimer = null;
            this.fadeResolve = null;
            if (!this.disposed) {
              this.workletNode.port.postMessage({ type: "flush" });
              this.gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
              this.gainNode.gain.setValueAtTime(1, this.ctx.currentTime);
            }
            resolve();
          }, BARGE_IN_FADE_MS);
        });
      }
    }

    const finish = this.activeFinish;
    this.activeFinish = null;
    finish?.({
      aborted: true,
      underrunCount: this.lastUnderrunCount,
      droppedSamples: this.lastDroppedSamples,
    });

    return { playedMs };
  }

  /** Immediately flushes buffered audio and resets stateful decoder/resampler without waiting for a fade window. */
  stopImmediate(): void {
    this.held = false;
    this.clearFadeTimer();
    this.activeAbort?.abort();
    this.activeDecoder?.reset();
    this.activeDecoder = null;
    this.activeResampler?.reset();
    this.activeResampler = null;
    this.tracker.onStop();
    this.notifyBackpressure();
    if (!this.disposed) {
      this.workletNode.port.postMessage({ type: "flush" });
    }
    const finish = this.activeFinish;
    this.activeFinish = null;
    finish?.({
      aborted: true,
      underrunCount: this.lastUnderrunCount,
      droppedSamples: this.lastDroppedSamples,
    });
  }

  /** Current elapsed playback time of the active or most recent stream (ms). */
  getPlayedMs(): number {
    return this.tracker.currentPlayedMs(monotonicNowMs());
  }

  /** Tears down the worklet, audio element (if AEC-routed), and owned AudioContext. */
  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.stopImmediate();
    this.disposed = true;
    this.notifyBackpressure();
    if (typeof this.ctx.removeEventListener === "function") {
      this.ctx.removeEventListener("statechange", this.onContextStateChange);
    }
    this.workletNode.port.postMessage({ type: "dispose" });
    this.workletNode.disconnect();
    this.gainNode.disconnect();
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.srcObject = null;
    }
    if (this.mediaDest) {
      for (const track of this.mediaDest.stream.getTracks()) track.stop();
    }
    if (this.ownsContext && this.ctx.state !== "closed") {
      await this.ctx.close().catch(() => undefined);
    }
  }
}

export async function createPcmStreamPlayer(options: PcmStreamPlayerOptions = {}): Promise<PcmStreamPlayer> {
  return PcmStreamPlayer.create(options);
}
