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
export { evaluateClone, cloneRoundTripThresholds, type CloneEvaluation, type ProbeScore } from "./quality";
export {
  decideSpeakerCriterion,
  GENUINE_FLOOR_MIN_WINDOWS,
  SPEAKER_CRITERION_POLICY,
  SPEAKER_SIMILARITY_FLOOR,
  type SpeakerCriterionDecision,
  type SpeakerCriterionEvidence,
  type SpeakerCriterionPolicy,
  type SpeakerUnmeasuredReason,
  type SpeakerVerifier,
} from "./speaker";
export { heldOutWindowWavs, scoreGenuineHeldOutCloud } from "./speaker-cloud";
export {
  ECAPA_ONNX_SHA256,
  loadEcapaSpeakerVerifier,
  speakerModelFromEnv,
  type EcapaSpeakerVerifier,
  type LoadEcapaOptions,
} from "./speaker-onnx";
export { spokenProbeLanguages, toProbeLanguage, type ProbeLanguage, type SpokenLanguageInput } from "./spoken";
export {
  CUT_MAX_MS,
  CUT_MIN_MS,
  HELD_OUT_MIN_MS,
  MIN_CLONE_SPEECH_MS,
  MIN_SAMPLE_SPEECH_MS,
  SPEAKER_WINDOW_MS,
  referenceClean,
  selectCleanCut,
  type CleanCut,
  type CutCandidate,
  type CutSpan,
  type HeldOutPiece,
  type SpeakerSpan,
} from "./cut";
export {
  TARGET_LUFS,
  TARGET_TRUE_PEAK_DBTP,
  kWeightHighPass,
  kWeightShelf,
  measureLoudness,
  normaliseLoudness,
  truePeakDbtp,
  type LoudnessReading,
  type NormalisedAudio,
} from "./loudness";
export { renderPlaybackWav, SENTENCE_GAP_MS, type PlaybackWav } from "./playback-level";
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
