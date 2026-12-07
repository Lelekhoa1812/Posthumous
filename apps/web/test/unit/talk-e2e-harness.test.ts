import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createConversationMetricsTracker } from "@/lib/talk/conversation-metrics";
import { isBackchannelOrNonSpeech, isDecisiveInterruption } from "@/lib/talk/false-barge-in";
import { heardAtBargeIn } from "@/lib/talk/heard";
import { buildTalkMetricsPayload, TalkMetricsPayloadSchema } from "@/lib/talk/metrics-payload";
import { parseStreamingWavHeader, shouldUseMediaStreamAec, StreamResampler } from "@/lib/talk/stream-player";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const REPO_ROOT = resolve(WEB_ROOT, "../..");
const HARNESS_SCRIPT = resolve(REPO_ROOT, "scripts/ui/talk-e2e.mjs");
const WORKLET_PATH = resolve(WEB_ROOT, "public/audio/pcm-stream-worklet.js");

const EXPECTED_CHECK_IDS = [
  "audioworklet-pcm-playback",
  "worklet-microfade-ringcap",
  "rational-resampler-24k-to-44k1",
  "barge-in-backchannel-en-vi",
  "inter-segment-prefetch-ordering",
  "autoplay-notallowed-recovery",
  "telemetry-invariant7-allowlist",
  "mid-sentence-pcm-hold-resume",
  "multi-turn-en-vi-stress-aec",
  "thinking-cue-settle-no-overlap",
  "worklet-backpressure-zero-drop",
  "lexical-hesitation-local-pause-resume",
  "thinking-bargein-audio-suppression",
] as const;

describe("Wave 13A/15B talk-e2e.mjs harness: syntax, zero-secret posture, and scenario invariants", () => {
  const source = readFileSync(HARNESS_SCRIPT, "utf8");

  it("passes `node --check scripts/ui/talk-e2e.mjs` cleanly", () => {
    expect(existsSync(HARNESS_SCRIPT)).toBe(true);
    expect(() => {
      execFileSync(process.execPath, ["--check", HARNESS_SCRIPT], {
        cwd: REPO_ROOT,
        stdio: "pipe",
      });
    }).not.toThrow();
  });

  it("defines all 13 live Chromium checks, CLI --json support, strict error gates, and required asset routes", () => {
    expect(EXPECTED_CHECK_IDS).toHaveLength(13);
    for (const id of EXPECTED_CHECK_IDS) {
      expect(source).toContain(`"${id}"`);
    }
    expect(source).toContain("--autoplay-policy=no-user-gesture-required");
    expect(source).toContain("--json");
    expect(source).toContain("process.exit(1)");
    expect(source).toContain('page.on("pageerror"');
    expect(source).toContain('msg.type() === "error"');
    expect(source).toContain("/audio/pcm-stream-worklet.js");
    expect(source).toContain("/models/smart-turn-v3.2-cpu.onnx");
    expect(source).toContain("missing_ai_provenance");
    expect(source).toContain("NotAllowedError");
    expect(source).toContain("bargeInStop");
    expect(source).toContain("nextSegmentTarget");
    expect(source).toContain("buildTalkMetricsPayload");
    expect(source).toContain("pauseForHold");
    expect(source).toContain("resumeFromHold");
    expect(source).toContain("isPausedForHold");
    expect(source).toContain("shouldUseMediaStreamAec");
    expect(source).toContain("activeOwnerToken");
  });

  it("is self-contained and zero-secret (reads no provider keys or DB credentials)", () => {
    const forbiddenSecretRefs = [
      "DATABASE_URL",
      "NEON_POSTGRES_URL",
      "OPENAI_API_KEY",
      "ELEVENLABS_API_KEY",
      "FISH_AUDIO_API_KEY",
      "ANTHROPIC_API_KEY",
      "GEMINI_API_KEY",
      "UPSTASH_REDIS",
      "MONGODB_URI",
      "readFileSync(\".env\"",
    ];
    for (const token of forbiddenSecretRefs) {
      expect(source).not.toContain(token);
    }
    // Invariant 8: test-only mock autoplay and deferred cue play gates are explicitly named as mocks.
    expect(source).toContain("mockAutoplayUnlocked");
    expect(source).toContain("mockDeferredCuePlayB");
    expect(source).toContain("mockDeferredCuePlayC");
  });

  it("serves an existing AudioWorklet script that registers pcm-stream-processor", () => {
    expect(existsSync(WORKLET_PATH)).toBe(true);
    const workletSrc = readFileSync(WORKLET_PATH, "utf8");
    expect(workletSrc).toContain('registerProcessor("pcm-stream-processor"');
  });

  it("matches offline scenario invariants for resampler, EN+VI barge-in/backchannel, WAV provenance, and Invariant 7", () => {
    // Exact rational 24 kHz -> 44.1 kHz resampling
    const signal = new Float32Array(24_000);
    for (let i = 0; i < signal.length; i += 1) {
      signal[i] = Math.sin((2 * Math.PI * 440 * i) / 24_000) * 0.75;
    }
    const full = new StreamResampler(24_000, 44_100).process(signal);
    const chunkedResampler = new StreamResampler(24_000, 44_100);
    const chunks: Float32Array[] = [];
    for (let offset = 0; offset < signal.length; offset += 113) {
      chunks.push(chunkedResampler.process(signal.subarray(offset, Math.min(signal.length, offset + 113))));
    }
    const chunkedLen = chunks.reduce((sum, c) => sum + c.length, 0);
    expect(full.length).toBe(44_099);
    expect(chunkedLen).toBe(44_099);
    expect(full.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);

    // EN + VI backchannel vs decisive interruption discrimination + heard reporting
    expect(isBackchannelOrNonSpeech("mm-hm", "en")).toBe(true);
    expect(isDecisiveInterruption("mm-hm", "en")).toBe(false);
    expect(isBackchannelOrNonSpeech("dạ", "vi")).toBe(true);
    expect(isDecisiveInterruption("dạ", "vi")).toBe(false);
    expect(isBackchannelOrNonSpeech("wait stop", "en")).toBe(false);
    expect(isDecisiveInterruption("wait stop", "en")).toBe(true);
    expect(isBackchannelOrNonSpeech("dừng lại", "vi")).toBe(false);
    expect(isDecisiveInterruption("dừng lại", "vi")).toBe(true);

    const heard = heardAtBargeIn({
      lines: [{ voice: "SPEAK" }, { voice: "TEXT_ONLY" }, { voice: "SPEAK" }],
      playing: { index: 2, segment: 0, playedMs: 120 },
      lastFinished: 0,
    });
    expect(heard.heard).toEqual({ lastFullLineIndex: 1, cutLineIndex: 2 });
    expect(heard.unheard).toEqual([2]);

    // Fail-closed WAV header rejection when RIFF/WAVE lacks LIST/INFO provenance
    const headerOnly = new Uint8Array(44);
    headerOnly.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
    headerOnly.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
    headerOnly.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt 
    const view = new DataView(headerOnly.buffer);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 24_000, true);
    view.setUint32(28, 48_000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    headerOnly.set([0x64, 0x61, 0x74, 0x61], 36); // data
    view.setUint32(40, 0xffff_ffff, true);
    expect(parseStreamingWavHeader(headerOnly)).toEqual({ status: "error", reason: "missing_ai_provenance" });

    // Invariant 7 telemetry allowlist strips smuggled keys and rejects extras
    const tracker = createConversationMetricsTracker();
    tracker.beginTurn({
      locale: "vi",
      speechEndMs: 100,
      firstAudioMs: 320,
      transport: "pcm_stream",
      provenanceVerified: true,
    });
    const payload = buildTalkMetricsPayload(tracker.snapshot(), "vi");
    expect(TalkMetricsPayloadSchema.safeParse(payload).success).toBe(true);
    expect(TalkMetricsPayloadSchema.safeParse({ ...payload, transcript: "leaked" }).success).toBe(false);

    // Wave 15B AEC UA matrix invariants (Android & Firefox true; Desktop Chrome, Safari, iOS false)
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36",
      ),
    ).toBe(true);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:128.0) Gecko/20100101 Firefox/128.0",
      ),
    ).toBe(true);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      ),
    ).toBe(false);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      ),
    ).toBe(false);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(false);
  });
});
