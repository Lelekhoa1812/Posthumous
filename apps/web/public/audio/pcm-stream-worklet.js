/**
 * Zero-GC AudioWorkletProcessor for streaming mono PCM playback.
 *
 * Maintains a pre-allocated bounded Float32Array ring buffer (~15 s capacity at 24 kHz, scaled up
 * when the AudioContext runs at a higher sample rate and hard-capped to prevent unbounded memory
 * allocation), smooth linear micro-fades (32-64 samples, ~0.7-1.3 ms) on playback start,
 * underrun entry/exit, natural end, and stop/flush/clear commands so audio transitions are
 * click-free, periodic playedSamples progress reporting, and strictly numeric status counters
 * (never logging or posting audio samples).
 */

const DEFAULT_CAPACITY_SECONDS = 15;
const MAX_CAPACITY_SECONDS = 30;
const MIN_CAPACITY_FLOOR_SAMPLES = 1_024;
const MIN_DEFAULT_CAPACITY_SAMPLES = 24_000 * DEFAULT_CAPACITY_SECONDS; // 360,000 samples (15 s at 24 kHz)
const MAX_CAPACITY_HARD_SAMPLES = 96_000 * MAX_CAPACITY_SECONDS; // 2,880,000 samples (~11.5 MB hard cap)
const FADE_DURATION_SECONDS = 0.001; // ~1 ms anti-click micro-fade
const PREBUFFER_DURATION_SECONDS = 0.04; // ~40 ms jitter pre-buffer (bypassed immediately on "end")
const MIN_FADE_SAMPLES = 32;
const MAX_FADE_SAMPLES = 64;
const SILENCE_EPSILON = 1e-6;
const PROGRESS_INTERVAL_SECONDS = 0.05;

class PcmStreamProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const sr = typeof sampleRate === "number" && Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24_000;
    const maxCap = Math.min(
      MAX_CAPACITY_HARD_SAMPLES,
      Math.max(MIN_DEFAULT_CAPACITY_SAMPLES * 2, Math.round(sr * MAX_CAPACITY_SECONDS)),
    );
    const defaultCap = Math.min(
      maxCap,
      Math.max(MIN_DEFAULT_CAPACITY_SAMPLES, Math.round(sr * DEFAULT_CAPACITY_SECONDS)),
    );
    const requested = options && options.processorOptions && options.processorOptions.capacitySamples;
    this.capacity =
      typeof requested === "number" && Number.isFinite(requested) && requested >= MIN_CAPACITY_FLOOR_SAMPLES
        ? Math.min(maxCap, Math.floor(requested))
        : defaultCap;

    // Anti-click micro-fade length clamped to 32-64 samples (~0.7-1.3 ms across 24-96 kHz).
    this.fadeSamples = Math.max(
      MIN_FADE_SAMPLES,
      Math.min(MAX_FADE_SAMPLES, Math.round(sr * FADE_DURATION_SECONDS)),
    );

    // ~40 ms jitter pre-buffer (bypassed immediately on "end" or when explicitly set to 0 in processorOptions).
    const defaultPrebuffer = Math.min(Math.floor(this.capacity / 4), Math.round(sr * PREBUFFER_DURATION_SECONDS));
    const requestedPrebuffer = options && options.processorOptions && options.processorOptions.prebufferSamples;
    this.prebufferSamples =
      typeof requestedPrebuffer === "number" && Number.isFinite(requestedPrebuffer) && requestedPrebuffer >= 0
        ? Math.min(Math.floor(this.capacity / 2), Math.floor(requestedPrebuffer))
        : defaultPrebuffer;
    this.primed = this.prebufferSamples === 0;

    // Allocated once; process() never allocates typed arrays or views.
    this.ring = new Float32Array(this.capacity);
    this.readPos = 0;
    this.writePos = 0;
    this.available = 0;

    this.ended = false;
    this.drainedNotified = false;
    this.stopped = false;
    this.paused = false;
    this.disposed = false;

    this.playedSamples = 0;
    this.underrunCount = 0;
    this.droppedSamples = 0;
    this.inUnderrun = false;
    this.lastSample = 0;

    // Micro-fade state (all primitive fields to stay zero-GC inside process()).
    this.needsFadeIn = true;
    this.fadeInStart = 0;
    this.fadeInPos = 0;
    this.fadeInTotal = 0;
    this.fadeOutStart = 0;
    this.fadeOutPos = 0;
    this.fadeOutTotal = 0;

    this.reportIntervalSamples = Math.max(128, Math.round(sr * PROGRESS_INTERVAL_SECONDS));
    this.reportCounter = 0;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  startFadeOut(fromSample) {
    this.fadeInPos = 0;
    this.fadeInTotal = 0;
    if (fromSample > SILENCE_EPSILON || fromSample < -SILENCE_EPSILON) {
      this.fadeOutStart = fromSample;
      this.fadeOutPos = 0;
      this.fadeOutTotal = this.fadeSamples;
    } else {
      this.fadeOutStart = 0;
      this.fadeOutPos = 0;
      this.fadeOutTotal = 0;
      this.lastSample = 0;
    }
  }

  writeFadeOut(ch0, startIndex, frames) {
    let last = this.lastSample;
    let pos = this.fadeOutPos;
    const total = this.fadeOutTotal;
    const startVal = this.fadeOutStart;

    for (let i = startIndex; i < frames; i += 1) {
      if (pos < total) {
        pos += 1;
        if (pos >= total) {
          last = 0;
        } else {
          last = startVal * (1 - pos / total);
        }
      } else {
        last = 0;
      }
      ch0[i] = last;
    }

    if (pos >= total) {
      this.fadeOutPos = 0;
      this.fadeOutTotal = 0;
      this.fadeOutStart = 0;
    } else {
      this.fadeOutPos = pos;
    }
    this.lastSample = last;
  }

  handleMessage(msg) {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "push") {
      const samples = msg.samples;
      if (!samples || !samples.length) return;
      this.ended = false;
      this.drainedNotified = false;
      this.stopped = false;

      const free = this.capacity - this.available;
      const count = samples.length < free ? samples.length : free;
      if (samples.length > count) {
        this.droppedSamples += samples.length - count;
      }
      const cap = this.capacity;
      let wp = this.writePos;
      const ring = this.ring;
      for (let i = 0; i < count; i += 1) {
        ring[wp] = samples[i];
        wp += 1;
        if (wp === cap) wp = 0;
      }
      this.writePos = wp;
      this.available += count;
      if (!this.primed && this.available >= this.prebufferSamples) {
        this.primed = true;
      }
      return;
    }

    if (msg.type === "pause") {
      if (!this.paused) {
        this.paused = true;
        this.needsFadeIn = true;
        this.startFadeOut(this.lastSample);
      }
      this.port.postMessage({
        type: "paused",
        playedSamples: this.playedSamples,
        bufferedSamples: this.available,
        underrunCount: this.underrunCount,
        droppedSamples: this.droppedSamples,
      });
      return;
    }

    if (msg.type === "resume") {
      if (this.paused) {
        this.paused = false;
        this.needsFadeIn = true;
      }
      this.port.postMessage({
        type: "resumed",
        playedSamples: this.playedSamples,
        bufferedSamples: this.available,
        underrunCount: this.underrunCount,
        droppedSamples: this.droppedSamples,
      });
      if (this.ended && this.available === 0 && !this.drainedNotified) {
        this.drainedNotified = true;
        this.port.postMessage({
          type: "ended",
          playedSamples: this.playedSamples,
          underrunCount: this.underrunCount,
          droppedSamples: this.droppedSamples,
        });
      }
      return;
    }

    if (msg.type === "end") {
      this.ended = true;
      this.primed = true;
      if (!this.paused && this.available === 0) {
        this.needsFadeIn = true;
        if (this.fadeOutTotal === 0 && (this.lastSample > SILENCE_EPSILON || this.lastSample < -SILENCE_EPSILON)) {
          this.startFadeOut(this.lastSample);
        }
        if (!this.drainedNotified) {
          this.drainedNotified = true;
          this.port.postMessage({
            type: "ended",
            playedSamples: this.playedSamples,
            underrunCount: this.underrunCount,
            droppedSamples: this.droppedSamples,
          });
        }
      }
      return;
    }

    if (msg.type === "flush" || msg.type === "stop" || msg.type === "clear") {
      const prevPlayed = this.playedSamples;
      const prevUnderrun = this.underrunCount;
      const prevDropped = this.droppedSamples;
      this.readPos = 0;
      this.writePos = 0;
      this.available = 0;
      this.ended = false;
      this.drainedNotified = false;
      this.paused = false;
      this.primed = this.prebufferSamples === 0;
      this.inUnderrun = false;
      this.reportCounter = 0;
      this.needsFadeIn = true;
      // Preserve lastSample and ramp it smoothly to zero so stop/flush/clear never hard-steps.
      this.startFadeOut(this.lastSample);
      if (msg.type === "stop") {
        this.stopped = true;
      }
      if (msg.resetPlayed !== false) {
        this.playedSamples = 0;
        this.underrunCount = 0;
        this.droppedSamples = 0;
      }
      this.port.postMessage({
        type: "flushed",
        playedSamples: prevPlayed,
        underrunCount: prevUnderrun,
        droppedSamples: prevDropped,
      });
      return;
    }

    if (msg.type === "status") {
      this.port.postMessage({
        type: "status",
        playedSamples: this.playedSamples,
        bufferedSamples: this.available,
        underrunCount: this.underrunCount,
        droppedSamples: this.droppedSamples,
        capacity: this.capacity,
      });
      return;
    }

    if (msg.type === "dispose") {
      this.disposed = true;
      this.readPos = 0;
      this.writePos = 0;
      this.available = 0;
      this.lastSample = 0;
      this.fadeInPos = 0;
      this.fadeInTotal = 0;
      this.fadeOutPos = 0;
      this.fadeOutTotal = 0;
    }
  }

  process(_inputs, outputs) {
    if (this.disposed) return false;
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const ch0 = output[0];
    const frames = ch0.length;
    const ring = this.ring;
    const cap = this.capacity;

    if (this.paused) {
      if (this.fadeOutTotal === 0 && (this.lastSample > SILENCE_EPSILON || this.lastSample < -SILENCE_EPSILON)) {
        this.startFadeOut(this.lastSample);
      }
      this.writeFadeOut(ch0, 0, frames);
    } else if (this.stopped || (!this.primed && !this.ended) || this.available === 0) {
      if (this.fadeOutTotal === 0 && (this.lastSample > SILENCE_EPSILON || this.lastSample < -SILENCE_EPSILON)) {
        this.startFadeOut(this.lastSample);
      }
      this.writeFadeOut(ch0, 0, frames);

      if (!this.stopped && !this.ended && this.primed && this.playedSamples > 0 && !this.inUnderrun) {
        this.inUnderrun = true;
        this.underrunCount += 1;
        this.needsFadeIn = true;
      }

      if (this.ended && !this.drainedNotified) {
        this.drainedNotified = true;
        this.needsFadeIn = true;
        this.port.postMessage({
          type: "ended",
          playedSamples: this.playedSamples,
          underrunCount: this.underrunCount,
          droppedSamples: this.droppedSamples,
        });
      }
    } else {
      this.inUnderrun = false;
      this.fadeOutPos = 0;
      this.fadeOutTotal = 0;
      this.fadeOutStart = 0;

      if (this.needsFadeIn) {
        this.needsFadeIn = false;
        this.fadeInStart = this.lastSample;
        this.fadeInPos = 0;
        this.fadeInTotal = this.fadeSamples;
      }

      const toRead = this.available < frames ? this.available : frames;
      let rp = this.readPos;
      let last = this.lastSample;
      let fadePos = this.fadeInPos;
      const fadeTotal = this.fadeInTotal;
      const fadeStart = this.fadeInStart;

      for (let i = 0; i < toRead; i += 1) {
        const raw = ring[rp];
        if (fadePos < fadeTotal) {
          fadePos += 1;
          const t = fadePos / fadeTotal;
          last = fadeStart + (raw - fadeStart) * t;
        } else {
          last = raw;
        }
        ch0[i] = last;
        rp += 1;
        if (rp === cap) rp = 0;
      }

      if (fadePos >= fadeTotal) {
        this.fadeInPos = 0;
        this.fadeInTotal = 0;
        this.fadeInStart = 0;
      } else {
        this.fadeInPos = fadePos;
      }

      this.readPos = rp;
      this.available -= toRead;
      this.playedSamples += toRead;
      this.reportCounter += toRead;
      this.lastSample = last;

      if (toRead < frames) {
        this.startFadeOut(last);
        this.writeFadeOut(ch0, toRead, frames);
        if (this.ended && !this.drainedNotified) {
          this.drainedNotified = true;
          this.needsFadeIn = true;
          this.port.postMessage({
            type: "ended",
            playedSamples: this.playedSamples,
            underrunCount: this.underrunCount,
            droppedSamples: this.droppedSamples,
          });
        } else if (!this.ended) {
          this.inUnderrun = true;
          this.underrunCount += 1;
          this.needsFadeIn = true;
        }
      }

      if (this.reportCounter >= this.reportIntervalSamples) {
        this.reportCounter = 0;
        this.port.postMessage({
          type: "progress",
          playedSamples: this.playedSamples,
          bufferedSamples: this.available,
          underrunCount: this.underrunCount,
          droppedSamples: this.droppedSamples,
        });
      }
    }

    // Mirror mono output across any extra destination channels without allocation.
    for (let c = 1; c < output.length; c += 1) {
      const ch = output[c];
      for (let i = 0; i < frames; i += 1) {
        ch[i] = ch0[i];
      }
    }

    return true;
  }
}

registerProcessor("pcm-stream-processor", PcmStreamProcessor);
