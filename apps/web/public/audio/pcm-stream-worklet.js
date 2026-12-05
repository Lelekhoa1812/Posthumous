/**
 * Zero-GC AudioWorkletProcessor for streaming mono PCM playback.
 *
 * Maintains a pre-allocated Float32Array ring buffer (~15 s capacity at 24 kHz, scaled up when the
 * AudioContext runs at a higher sample rate), smooth exponential underrun decay to avoid step clicks,
 * periodic playedSamples progress reporting, and instant stop/flush handling for barge-in.
 */

const DEFAULT_CAPACITY_SECONDS = 15;
const MIN_CAPACITY_SAMPLES = 24_000 * DEFAULT_CAPACITY_SECONDS; // 360,000 samples (15 s at 24 kHz)
const UNDERRUN_DECAY = 0.85;
const SILENCE_EPSILON = 1e-5;
const PROGRESS_INTERVAL_SECONDS = 0.05;

class PcmStreamProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const requested = options && options.processorOptions && options.processorOptions.capacitySamples;
    const defaultCap = Math.max(MIN_CAPACITY_SAMPLES, Math.round(sampleRate * DEFAULT_CAPACITY_SECONDS));
    this.capacity = typeof requested === "number" && requested >= 1024 ? Math.floor(requested) : defaultCap;

    // Allocated once; process() never allocates typed arrays or views.
    this.ring = new Float32Array(this.capacity);
    this.readPos = 0;
    this.writePos = 0;
    this.available = 0;

    this.ended = false;
    this.drainedNotified = false;
    this.stopped = false;
    this.disposed = false;

    this.playedSamples = 0;
    this.underrunCount = 0;
    this.inUnderrun = false;
    this.lastSample = 0;

    this.reportIntervalSamples = Math.max(128, Math.round(sampleRate * PROGRESS_INTERVAL_SECONDS));
    this.reportCounter = 0;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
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
      return;
    }

    if (msg.type === "end") {
      this.ended = true;
      if (this.available === 0 && !this.drainedNotified) {
        this.drainedNotified = true;
        this.port.postMessage({
          type: "ended",
          playedSamples: this.playedSamples,
          underrunCount: this.underrunCount,
        });
      }
      return;
    }

    if (msg.type === "flush" || msg.type === "stop") {
      const prevPlayed = this.playedSamples;
      this.readPos = 0;
      this.writePos = 0;
      this.available = 0;
      this.ended = false;
      this.drainedNotified = false;
      this.inUnderrun = false;
      this.lastSample = 0;
      this.reportCounter = 0;
      if (msg.type === "stop") {
        this.stopped = true;
      }
      if (msg.resetPlayed !== false) {
        this.playedSamples = 0;
        this.underrunCount = 0;
      }
      this.port.postMessage({
        type: "flushed",
        playedSamples: prevPlayed,
      });
      return;
    }

    if (msg.type === "dispose") {
      this.disposed = true;
      this.readPos = 0;
      this.writePos = 0;
      this.available = 0;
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

    if (this.stopped || this.available === 0) {
      // Smoothly decay any residual non-zero sample to zero so underruns never click.
      let last = this.lastSample;
      for (let i = 0; i < frames; i += 1) {
        if (last !== 0) {
          last *= UNDERRUN_DECAY;
          if (last > -SILENCE_EPSILON && last < SILENCE_EPSILON) last = 0;
        }
        ch0[i] = last;
      }
      this.lastSample = last;

      if (!this.stopped && !this.ended && this.playedSamples > 0 && !this.inUnderrun) {
        this.inUnderrun = true;
        this.underrunCount += 1;
      }

      if (this.ended && !this.drainedNotified) {
        this.drainedNotified = true;
        this.port.postMessage({
          type: "ended",
          playedSamples: this.playedSamples,
          underrunCount: this.underrunCount,
        });
      }
    } else {
      this.inUnderrun = false;
      const toRead = this.available < frames ? this.available : frames;
      let rp = this.readPos;
      let last = this.lastSample;

      for (let i = 0; i < toRead; i += 1) {
        last = ring[rp];
        ch0[i] = last;
        rp += 1;
        if (rp === cap) rp = 0;
      }

      this.readPos = rp;
      this.available -= toRead;
      this.playedSamples += toRead;
      this.reportCounter += toRead;

      if (toRead < frames) {
        for (let i = toRead; i < frames; i += 1) {
          if (last !== 0) {
            last *= UNDERRUN_DECAY;
            if (last > -SILENCE_EPSILON && last < SILENCE_EPSILON) last = 0;
          }
          ch0[i] = last;
        }
        if (this.ended && !this.drainedNotified) {
          this.drainedNotified = true;
          this.port.postMessage({
            type: "ended",
            playedSamples: this.playedSamples,
            underrunCount: this.underrunCount,
          });
        } else if (!this.ended) {
          this.inUnderrun = true;
          this.underrunCount += 1;
        }
      }
      this.lastSample = last;

      if (this.reportCounter >= this.reportIntervalSamples) {
        this.reportCounter = 0;
        this.port.postMessage({
          type: "progress",
          playedSamples: this.playedSamples,
          bufferedSamples: this.available,
          underrunCount: this.underrunCount,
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
