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

/** Smooth ducking transition window (ms). `setTargetAtTime` reaches ~95% of target in 3 time constants. */
export const DUCK_RAMP_MS = 60;
export const DUCK_TIME_CONSTANT_S = DUCK_RAMP_MS / 3_000;
/** Anti-click linear fade-out window on barge-in before flushing the worklet ring buffer (ms). */
export const BARGE_IN_FADE_MS = 15;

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

/**
 * Stateful phase-continuous linear resampler for mismatched WAV and AudioContext sample rates.
 * Returns the input chunk unchanged when `fromRate === toRate`.
 */
export class StreamResampler {
  private readonly ratio: number;
  private hasPrev = false;
  private prevSample = 0;
  private phase = 0;

  constructor(
    readonly fromRate: number,
    readonly toRate: number,
  ) {
    this.ratio = fromRate / toRate;
  }

  process(input: Float32Array): Float32Array {
    if (input.length === 0 || this.fromRate === this.toRate) return input;

    // Prepend previous chunk's final sample so interpolation across chunk boundaries stays continuous.
    const startOffset = this.hasPrev ? 1 : 0;
    const len = input.length + startOffset;
    const at = (index: number): number => {
      if (this.hasPrev && index === 0) return this.prevSample;
      return input[index - startOffset] ?? 0;
    };

    const maxIndex = len - 1;
    const estimated = Math.max(0, Math.ceil((maxIndex - this.phase) / this.ratio) + 1);
    const out = new Float32Array(estimated);
    let written = 0;
    let pos = this.phase;

    while (pos <= maxIndex) {
      const i0 = Math.floor(pos);
      const i1 = Math.min(maxIndex, i0 + 1);
      const frac = pos - i0;
      const s0 = at(i0);
      const s1 = at(i1);
      out[written] = s0 + (s1 - s0) * frac;
      written += 1;
      pos += this.ratio;
    }

    // Shift phase relative to the next chunk (where current last sample becomes index 0).
    this.phase = pos - maxIndex;
    this.prevSample = input[input.length - 1] ?? 0;
    this.hasPrev = true;

    return written === out.length ? out : out.subarray(0, written).slice();
  }

  reset(): void {
    this.hasPrev = false;
    this.prevSample = 0;
    this.phase = 0;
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

  constructor(private sampleRate: number) {}

  reset(sampleRate?: number): void {
    if (sampleRate !== undefined && sampleRate > 0) this.sampleRate = sampleRate;
    this.pushedSamples = 0;
    this.reportedSamples = 0;
    this.lastReportNowMs = 0;
    this.playing = false;
  }

  onPush(sampleCount: number, nowMs: number): void {
    if (sampleCount <= 0) return;
    if (!this.playing) {
      this.playing = true;
      this.lastReportNowMs = nowMs;
    }
    this.pushedSamples += sampleCount;
  }

  onWorkletProgress(playedSamples: number, nowMs: number): void {
    this.reportedSamples = Math.max(this.reportedSamples, playedSamples);
    this.lastReportNowMs = nowMs;
  }

  onStop(finalPlayedSamples?: number): number {
    if (finalPlayedSamples !== undefined) {
      this.reportedSamples = Math.max(this.reportedSamples, finalPlayedSamples);
    }
    this.playing = false;
    return this.currentPlayedMs(this.lastReportNowMs);
  }

  currentPlayedMs(nowMs: number): number {
    const baseMs = computePlayedMs(this.reportedSamples, this.sampleRate);
    if (!this.playing) return Math.round(baseMs);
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
    public readonly reason: StreamingWavHeaderErrorReason | "worklet_unavailable" | "disposed",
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
};

type WorkletMessage =
  | { type: "progress"; playedSamples: number; bufferedSamples: number; underrunCount: number }
  | { type: "ended"; playedSamples: number; underrunCount: number }
  | { type: "flushed"; playedSamples: number };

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

  private disposed = false;
  private activeAbort: AbortController | null = null;
  private activeFinish: ((result: { aborted: boolean; underrunCount: number }) => void) | null = null;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private lastUnderrunCount = 0;

  private constructor(
    ctx: AudioContext,
    ownsContext: boolean,
    workletNode: AudioWorkletNode,
    gainNode: GainNode,
    mediaDest: MediaStreamAudioDestinationNode | null,
    audioEl: HTMLAudioElement | null,
  ) {
    this.ctx = ctx;
    this.ownsContext = ownsContext;
    this.workletNode = workletNode;
    this.gainNode = gainNode;
    this.mediaDest = mediaDest;
    this.audioEl = audioEl;
    this.tracker = new PlayedTimeTracker(ctx.sampleRate);

    this.workletNode.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "progress") {
        this.lastUnderrunCount = msg.underrunCount;
        this.tracker.onWorkletProgress(msg.playedSamples, monotonicNowMs());
      } else if (msg.type === "ended") {
        this.lastUnderrunCount = msg.underrunCount;
        this.tracker.onStop(msg.playedSamples);
        const finish = this.activeFinish;
        this.activeFinish = null;
        finish?.({ aborted: false, underrunCount: msg.underrunCount });
      } else if (msg.type === "flushed") {
        this.tracker.onStop(msg.playedSamples);
      }
    };
  }

  /** Initialises the AudioContext, loads the worklet module once per context, and wires the output graph. */
  static async create(options: PcmStreamPlayerOptions = {}): Promise<PcmStreamPlayer> {
    if (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined") {
      throw new PcmStreamPlayerError("worklet_unavailable", "AudioWorklet is not supported in this environment");
    }

    const ownsContext = !options.audioContext;
    const ctx = options.audioContext ?? new AudioContext({ sampleRate: PCM_DEFAULT_SAMPLE_RATE });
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

    if (options.useMediaStreamAec && typeof document !== "undefined") {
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

    return new PcmStreamPlayer(ctx, ownsContext, workletNode, gainNode, mediaDest, audioEl);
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
    if (this.ctx.state === "suspended") {
      await this.ctx.resume().catch(() => undefined);
    }
    if (this.audioEl && this.audioEl.paused) {
      void this.audioEl.play().catch(() => undefined);
    }

    this.gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
    this.gainNode.gain.setValueAtTime(1, this.ctx.currentTime);
    this.tracker.reset(this.ctx.sampleRate);
    this.lastUnderrunCount = 0;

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
    let headerBuf: Uint8Array = new Uint8Array(0);
    let header: StreamingWavHeader | null = null;
    let decoder: PcmInt16Decoder | null = null;
    let resampler: StreamResampler | null = null;
    let firstAudioEmitted = false;
    let aborted = false;

    const drainPromise = new Promise<{ aborted: boolean; underrunCount: number }>((resolve) => {
      this.activeFinish = resolve;
    });

    const pushPcmBytes = (pcmBytes: Uint8Array) => {
      if (!decoder || !resampler || pcmBytes.byteLength === 0) return;
      const decoded = decoder.decode(pcmBytes);
      if (decoded.length === 0) return;
      const ready = resampler.process(decoded);
      if (ready.length === 0) return;

      // Ensure the buffer transferred to the worklet owns only its slice.
      const transferable = ready.byteOffset === 0 && ready.byteLength === ready.buffer.byteLength ? ready : ready.slice();
      this.tracker.onPush(transferable.length, monotonicNowMs());
      this.workletNode.port.postMessage({ type: "push", samples: transferable }, [transferable.buffer]);
      if (!firstAudioEmitted) {
        firstAudioEmitted = true;
        opts.onFirstAudio?.();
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

          const trailingPcm = headerBuf.subarray(header.dataOffset);
          headerBuf = new Uint8Array(0);
          if (trailingPcm.byteLength > 0) {
            pushPcmBytes(trailingPcm);
          }
        } else {
          pushPcmBytes(chunk);
        }
      }

      if (abortController.signal.aborted) {
        aborted = true;
        await reader.cancel().catch(() => undefined);
        const finish = this.activeFinish;
        this.activeFinish = null;
        finish?.({ aborted: true, underrunCount: this.lastUnderrunCount });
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
      };
    } finally {
      opts.signal?.removeEventListener("abort", onExternalAbort);
      if (this.activeAbort === abortController) {
        this.activeAbort = null;
      }
      reader.releaseLock();
    }
  }

  /** Smoothly ducks playback volume over 60 ms using exponential `setTargetAtTime`. */
  duck(targetGain = 0.15): void {
    if (this.disposed) return;
    const clamped = Math.max(0, Math.min(1, targetGain));
    const now = this.ctx.currentTime;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setTargetAtTime(clamped, now, DUCK_TIME_CONSTANT_S);
  }

  /** Smoothly restores full playback volume over 60 ms using `setTargetAtTime`. */
  unduck(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setTargetAtTime(1, now, DUCK_TIME_CONSTANT_S);
  }

  /**
   * Interrupts playback for user barge-in: applies a 15 ms anti-click linear fade-out,
   * flushes the worklet ring buffer, restores gain for the next utterance, and returns exact `playedMs`.
   */
  async bargeInStop(): Promise<{ playedMs: number }> {
    const playedMs = this.tracker.currentPlayedMs(monotonicNowMs());
    this.tracker.onStop();
    this.activeAbort?.abort();

    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }

    if (!this.disposed) {
      const now = this.ctx.currentTime;
      const currentGain = this.gainNode.gain.value;
      this.gainNode.gain.cancelScheduledValues(now);
      this.gainNode.gain.setValueAtTime(currentGain, now);
      this.gainNode.gain.linearRampToValueAtTime(0, now + BARGE_IN_FADE_MS / 1000);

      await new Promise<void>((resolve) => {
        this.fadeTimer = setTimeout(() => {
          this.fadeTimer = null;
          if (!this.disposed) {
            this.workletNode.port.postMessage({ type: "flush" });
            this.gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
            this.gainNode.gain.setValueAtTime(1, this.ctx.currentTime);
          }
          resolve();
        }, BARGE_IN_FADE_MS);
      });
    }

    const finish = this.activeFinish;
    this.activeFinish = null;
    finish?.({ aborted: true, underrunCount: this.lastUnderrunCount });

    return { playedMs };
  }

  /** Immediately flushes buffered audio without waiting for a fade window. */
  stopImmediate(): void {
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.activeAbort?.abort();
    this.tracker.onStop();
    if (!this.disposed) {
      this.workletNode.port.postMessage({ type: "flush" });
    }
    const finish = this.activeFinish;
    this.activeFinish = null;
    finish?.({ aborted: true, underrunCount: this.lastUnderrunCount });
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
