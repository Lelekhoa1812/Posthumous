export { VoiceError, isVoiceError, type VoiceErrorCode } from "./errors";
export { loadSpeechKeys, envPrefix, memorialSlots, isMemorialSlot, type SpeechKey, type SpeechProvider } from "./keys";
export { MemoryKeyStateStore, RedisKeyStateStore, type KeyStateStore, type KeyScope } from "./state";
export { classify, type FetchLike } from "./http";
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
} from "./pool";
export { keysFor, voiceSettings, type VoiceDeps, type VoiceSettings } from "./config";
export { createTranscriber, type Transcriber, type TranscribeOptions } from "./stt";
export { createSynthesiser, MAX_SYNTHESIS_CHARS, type Synthesiser, type SpeakOptions } from "./tts";
export { normalizeSpeechText, splitSpeechSentences } from "./sentences";
export { speechCacheDigest, type SpeechCacheSettings } from "./cache-key";
export { createCloner, replicaLabelPrefix, type Cloner, type CloneRequest, type CloneResult } from "./clone";
export { evaluateClone, type CloneEvaluation, type ProbeScore } from "./quality";
export {
  FISH_FREE_MODEL,
  FISH_PAID_MODEL,
  MEMORIAL_FISH_CHUNK_LENGTH,
  MEMORIAL_FISH_LATENCY,
  assertMemorialFishModel,
  memorialFishPlayback,
  type FishSample,
} from "./providers/fish";
export { elevenSubscription, type ElevenCapability } from "./providers/elevenlabs";
export {
  formatVoiceRef,
  parseVoiceRef,
  type AudioInput,
  type Transcript,
  type TranscriptWord,
  type SynthesisOutput,
  type VoiceRef,
} from "./types";
export * from "./audio/index";
export * from "./metrics/index";
