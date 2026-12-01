export { VoiceError, isVoiceError, type VoiceErrorCode } from "./errors.js";
export { loadSpeechKeys, envPrefix, type SpeechKey, type SpeechProvider } from "./keys.js";
export { MemoryKeyStateStore, RedisKeyStateStore, type KeyStateStore, type KeyScope } from "./state.js";
export { classify, type FetchLike } from "./http.js";
export {
  runPooled,
  runPinned,
  COOL_SECONDS,
  type UsageEvent,
  type UsageSink,
  type UsageStatus,
  type SpeechFeature,
  type UnitKind,
  type PoolDeps,
} from "./pool.js";
export { keysFor, voiceSettings, type VoiceDeps, type VoiceSettings } from "./config.js";
export { createTranscriber, type Transcriber, type TranscribeOptions } from "./stt.js";
export { createSynthesiser, MAX_SYNTHESIS_CHARS, type Synthesiser, type SpeakOptions } from "./tts.js";
export { createCloner, type Cloner, type CloneRequest, type CloneResult } from "./clone.js";
export { evaluateClone, type CloneEvaluation, type ProbeScore } from "./quality.js";
export { FISH_FREE_MODEL, type FishSample } from "./providers/fish.js";
export { elevenSubscription, type ElevenCapability } from "./providers/elevenlabs.js";
export {
  formatVoiceRef,
  parseVoiceRef,
  type AudioInput,
  type Transcript,
  type TranscriptWord,
  type SynthesisOutput,
  type VoiceRef,
} from "./types.js";
export * from "./audio/index.js";
export * from "./metrics/index.js";
