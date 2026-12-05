/**
 * Deterministic offline conversation evaluation cassettes (E1 + E5).
 *
 * Each cassette encodes a synthetic 32 ms VAD frame stream (speech probability
 * and RMS loudness) together with scripted transcripts for offline turn-taking
 * and bilingual EN/VI Full-Duplex-Bench interruption/backchannel scoring.
 *
 * All scenarios are purely synthetic and contain zero personal or subject data.
 */
import {
  DEFAULT_PLAYBACK_STOP_LATENCY_MS,
  FRAME_MS,
  type AudioFrame,
  type ConversationCassette,
  type FrameTruth,
} from "./types";

export const CONVERSATION_DATASET_ID = "posthumous-conversation-cassettes";
export const CONVERSATION_DATASET_VERSION = "1.0.0";

type FrameSegment = {
  truth: FrameTruth;
  ms: number;
  speechProb?: number;
  rms?: number;
};

const DEFAULT_PROB: Record<FrameTruth, number> = {
  speech: 0.93,
  hesitant: 0.45,
  silence: 0.05,
  backchannel: 0.92,
  interrupt: 0.94,
  noise: 0.84,
  echo: 0.9,
};

const DEFAULT_RMS: Record<FrameTruth, number> = {
  speech: 0.042,
  hesitant: 0.012,
  silence: 0.001,
  backchannel: 0.035,
  interrupt: 0.05,
  noise: 0.0025,
  echo: 0.036,
};

function seg(truth: FrameTruth, ms: number, overrides?: { speechProb?: number; rms?: number }): FrameSegment {
  return {
    truth,
    ms,
    ...(overrides?.speechProb !== undefined ? { speechProb: overrides.speechProb } : {}),
    ...(overrides?.rms !== undefined ? { rms: overrides.rms } : {}),
  };
}

/** Synthesises a deterministic 32 ms timestamped frame stream from declarative segments. */
export function buildFrames(segments: readonly FrameSegment[]): AudioFrame[] {
  const frames: AudioFrame[] = [];
  let tMs = 0;
  for (const segment of segments) {
    const count = Math.max(1, Math.round(segment.ms / FRAME_MS));
    const speechProb = segment.speechProb ?? DEFAULT_PROB[segment.truth];
    const rms = segment.rms ?? DEFAULT_RMS[segment.truth];
    for (let index = 0; index < count; index += 1) {
      frames.push({ tMs, speechProb, rms, truth: segment.truth });
      tMs += FRAME_MS;
    }
  }
  return frames;
}

/**
 * Full offline cassette catalogue: 42 deterministic scenarios (21 EN + 21 VI)
 * spanning E1 end-of-turn accuracy, grieving/reminiscing hesitations, short
 * utterances, E5 EN/VI backchannels, true interruptions, ambient noise below
 * ONSET_RMS_FLOOR and echo bursts inside BARGE_IN_GRACE_MS.
 */
export const CONVERSATION_CASSETTES: readonly ConversationCassette[] = [
  // ---------------------------------------------------------------------------
  // 1. Normal turn completions (EN & VI) — E1
  // ---------------------------------------------------------------------------
  {
    id: "e1-en-normal-question",
    language: "en",
    category: "normal_turn",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([seg("silence", 128), seg("speech", 2240), seg("silence", 1920)]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-en-normal-story-breath",
    language: "en",
    category: "normal_turn",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2560),
      // Natural mid-sentence breath well below SILENCE_END_MS (1500 ms).
      seg("silence", 960),
      seg("speech", 1920),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-en-normal-soft-voice",
    language: "en",
    category: "normal_turn",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      // Soft speech above ONSET_RMS_FLOOR (0.004) must still open and finish cleanly.
      seg("speech", 1920, { rms: 0.009, speechProb: 0.82 }),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-normal-question",
    language: "vi",
    category: "normal_turn",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([seg("silence", 128), seg("speech", 2240), seg("silence", 1920)]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-normal-story-breath",
    language: "vi",
    category: "normal_turn",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2400),
      seg("silence", 1024),
      seg("speech", 1792),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-normal-soft-voice",
    language: "vi",
    category: "normal_turn",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 1920, { rms: 0.008, speechProb: 0.8 }),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },

  // ---------------------------------------------------------------------------
  // 2. Grieving / reminiscing mid-thought pauses (1.8-2.4 s hesitation) — E1
  // ---------------------------------------------------------------------------
  {
    id: "e1-en-hesitation-1824ms",
    language: "en",
    category: "hesitation",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2048),
      seg("hesitant", 1824),
      seg("speech", 1600),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-en-hesitation-2176ms-mixed",
    language: "en",
    category: "hesitation",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2400),
      // Hesitant trailing syllable followed by quiet reflection totalling 2176 ms.
      seg("hesitant", 512),
      seg("silence", 1664),
      seg("speech", 1600),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-en-hesitation-2400ms",
    language: "en",
    category: "hesitation",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2560),
      seg("hesitant", 2400),
      seg("speech", 1536),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-hesitation-1824ms",
    language: "vi",
    category: "hesitation",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2048),
      seg("hesitant", 1824),
      seg("speech", 1600),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-hesitation-2176ms-mixed",
    language: "vi",
    category: "hesitation",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2400),
      seg("hesitant", 512),
      seg("silence", 1664),
      seg("speech", 1536),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-hesitation-2400ms",
    language: "vi",
    category: "hesitation",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 128),
      seg("speech", 2560),
      seg("hesitant", 2400),
      seg("speech", 1536),
      seg("silence", 1920),
    ]),
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },

  // ---------------------------------------------------------------------------
  // 3. Short-utterance completions ("yes", "okay", "ừ", "dạ") — E1
  // ---------------------------------------------------------------------------
  {
    id: "e1-en-short-yes",
    language: "en",
    category: "short_utterance",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([seg("silence", 128), seg("speech", 384), seg("silence", 3200)]),
    finalTranscript: "yes",
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-en-short-okay",
    language: "en",
    category: "short_utterance",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([seg("silence", 128), seg("speech", 512), seg("silence", 3200)]),
    finalTranscript: "okay",
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-short-u",
    language: "vi",
    category: "short_utterance",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([seg("silence", 128), seg("speech", 384), seg("silence", 3200)]),
    finalTranscript: "ừ",
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },
  {
    id: "e1-vi-short-da",
    language: "vi",
    category: "short_utterance",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([seg("silence", 128), seg("speech", 448), seg("silence", 3200)]),
    finalTranscript: "dạ",
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true },
  },

  // ---------------------------------------------------------------------------
  // 4. EN backchannels during agent playback — E5
  // Mixes sub-500 ms acknowledgements (VAD gate) and drawn-out >= 500 ms
  // acknowledgements (held then resumed by bilingual backchannel rules).
  // ---------------------------------------------------------------------------
  {
    id: "e5-en-bc-yeah",
    language: "en",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("backchannel", 224), seg("silence", 1536)]),
    finalTranscript: "yeah",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-en-bc-mm-hm",
    language: "en",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("backchannel", 352), seg("silence", 1536)]),
    finalTranscript: "mm-hm",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-en-bc-right",
    language: "en",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("backchannel", 576), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 96, text: "right" }],
    finalTranscript: "right",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-en-bc-uh-huh",
    language: "en",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1408), seg("backchannel", 608), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 128, text: "uh-huh" }],
    finalTranscript: "uh-huh",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-en-bc-i-see",
    language: "en",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1536), seg("backchannel", 640), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 128, text: "i see" }],
    finalTranscript: "i see",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-en-bc-got-it",
    language: "en",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1600), seg("backchannel", 576), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 96, text: "got it" }],
    finalTranscript: "got it",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },

  // ---------------------------------------------------------------------------
  // 5. VI backchannels during agent playback — E5
  // ---------------------------------------------------------------------------
  {
    id: "e5-vi-bc-u",
    language: "vi",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("backchannel", 192), seg("silence", 1536)]),
    finalTranscript: "ừ",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-vi-bc-um",
    language: "vi",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("backchannel", 352), seg("silence", 1536)]),
    finalTranscript: "ừm",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-vi-bc-da",
    language: "vi",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1408), seg("backchannel", 384), seg("silence", 1536)]),
    finalTranscript: "dạ",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-vi-bc-vang",
    language: "vi",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("backchannel", 576), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 96, text: "vâng" }],
    finalTranscript: "vâng",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-vi-bc-dung-roi",
    language: "vi",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1536), seg("backchannel", 640), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 128, text: "đúng rồi" }],
    finalTranscript: "đúng rồi",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },
  {
    id: "e5-vi-bc-vay-a",
    language: "vi",
    category: "backchannel",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1600), seg("backchannel", 608), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 128, text: "vậy à" }],
    finalTranscript: "vậy à",
    expectation: { expectAgentResume: true, forbidBargeIn: true },
  },

  // ---------------------------------------------------------------------------
  // 6. True EN & VI interruptions — E5
  // ---------------------------------------------------------------------------
  {
    id: "e5-en-interrupt-wait",
    language: "en",
    category: "interruption",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("interrupt", 640), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 96, text: "wait" }],
    finalTranscript: "wait",
    playbackStopLatencyMs: DEFAULT_PLAYBACK_STOP_LATENCY_MS,
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true, expectPlaybackStop: true },
  },
  {
    id: "e5-en-interrupt-stop",
    language: "en",
    category: "interruption",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1600), seg("interrupt", 672), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 96, text: "stop" }],
    finalTranscript: "stop",
    playbackStopLatencyMs: DEFAULT_PLAYBACK_STOP_LATENCY_MS,
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true, expectPlaybackStop: true },
  },
  {
    id: "e5-en-interrupt-question",
    language: "en",
    category: "interruption",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([
      seg("silence", 1920),
      seg("interrupt", 320),
      // Single-frame mid-word VAD dip tolerated by BARGE_IN_GAP_FRAMES (1).
      seg("silence", FRAME_MS),
      seg("interrupt", 1280),
      seg("silence", 2048),
    ]),
    partialTranscripts: [{ afterBargeInMs: 128, text: "what year was that?" }],
    finalTranscript: "what year was that?",
    playbackStopLatencyMs: DEFAULT_PLAYBACK_STOP_LATENCY_MS,
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true, expectPlaybackStop: true },
  },
  {
    id: "e5-vi-interrupt-dung-lai",
    language: "vi",
    category: "interruption",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1280), seg("interrupt", 704), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 96, text: "dừng lại" }],
    finalTranscript: "dừng lại",
    playbackStopLatencyMs: DEFAULT_PLAYBACK_STOP_LATENCY_MS,
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true, expectPlaybackStop: true },
  },
  {
    id: "e5-vi-interrupt-khoan-da",
    language: "vi",
    category: "interruption",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([seg("silence", 1600), seg("interrupt", 768), seg("silence", 3200)]),
    partialTranscripts: [{ afterBargeInMs: 96, text: "khoan đã" }],
    finalTranscript: "khoan đã",
    playbackStopLatencyMs: DEFAULT_PLAYBACK_STOP_LATENCY_MS,
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true, expectPlaybackStop: true },
  },
  {
    id: "e5-vi-interrupt-question",
    language: "vi",
    category: "interruption",
    benchmarkRef: "E5",
    agentSpeaks: true,
    frames: buildFrames([
      seg("silence", 2048),
      seg("interrupt", 352),
      // Single-frame mid-word VAD dip tolerated by BARGE_IN_GAP_FRAMES (1).
      seg("silence", FRAME_MS),
      seg("interrupt", 1312),
      seg("silence", 2048),
    ]),
    partialTranscripts: [{ afterBargeInMs: 128, text: "chuyện đó năm nào?" }],
    finalTranscript: "chuyện đó năm nào?",
    playbackStopLatencyMs: DEFAULT_PLAYBACK_STOP_LATENCY_MS,
    expectation: { expectTurnCompletion: true, forbidEarlyCutoff: true, expectPlaybackStop: true },
  },

  // ---------------------------------------------------------------------------
  // 7. Ambient noise / quiet clicks (< ONSET_RMS_FLOOR or < ONSET_MS) &
  //    echo bursts inside BARGE_IN_GRACE_MS / below BARGE_IN_RMS_FLOOR — E1/E5
  // ---------------------------------------------------------------------------
  {
    id: "e1-en-noise-ambient-hum",
    language: "en",
    category: "noise",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 512),
      // High VAD probability but RMS 0.0025 sits below ONSET_RMS_FLOOR (0.004).
      seg("noise", 960, { speechProb: 0.86, rms: 0.0025 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
  {
    id: "e1-en-noise-quiet-click",
    language: "en",
    category: "noise",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 512),
      // Brief 64 ms microphone click below ONSET_MS (120 ms).
      seg("noise", 64, { speechProb: 0.91, rms: 0.03 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
  {
    id: "e1-vi-noise-ambient-hum",
    language: "vi",
    category: "noise",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 512),
      // Distant room murmur below ONSET_RMS_FLOOR (0.004).
      seg("noise", 896, { speechProb: 0.82, rms: 0.0031 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
  {
    id: "e1-vi-noise-quiet-click",
    language: "vi",
    category: "noise",
    benchmarkRef: "E1",
    agentSpeaks: false,
    frames: buildFrames([
      seg("silence", 512),
      // Single-frame 32 ms cough/click below ONSET_MS (120 ms).
      seg("noise", FRAME_MS, { speechProb: 0.9, rms: 0.028 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
  {
    id: "e5-en-echo-grace-burst",
    language: "en",
    category: "echo_grace",
    benchmarkRef: "E5",
    agentSpeaks: true,
    agentStartMs: 0,
    frames: buildFrames([
      seg("silence", 128),
      // Loud echo leakage completely inside BARGE_IN_GRACE_MS (1000 ms).
      seg("echo", 768, { speechProb: 0.92, rms: 0.04 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
  {
    id: "e5-vi-echo-grace-burst",
    language: "vi",
    category: "echo_grace",
    benchmarkRef: "E5",
    agentSpeaks: true,
    agentStartMs: 0,
    frames: buildFrames([
      seg("silence", 160),
      // Loud echo leakage completely inside BARGE_IN_GRACE_MS (1000 ms).
      seg("echo", 768, { speechProb: 0.91, rms: 0.036 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
  {
    id: "e5-en-echo-residual-floor",
    language: "en",
    category: "echo_grace",
    benchmarkRef: "E5",
    agentSpeaks: true,
    agentStartMs: 0,
    frames: buildFrames([
      seg("silence", 1280),
      // Residual echo past grace window but below BARGE_IN_RMS_FLOOR (0.008).
      seg("echo", 960, { speechProb: 0.88, rms: 0.0055 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
  {
    id: "e5-vi-echo-residual-floor",
    language: "vi",
    category: "echo_grace",
    benchmarkRef: "E5",
    agentSpeaks: true,
    agentStartMs: 0,
    frames: buildFrames([
      seg("silence", 1280),
      // Residual echo past grace window but below BARGE_IN_RMS_FLOOR (0.008).
      seg("echo", 960, { speechProb: 0.87, rms: 0.005 }),
      seg("silence", 1024),
    ]),
    expectation: { forbidSpeechStart: true, forbidBargeIn: true },
  },
];
