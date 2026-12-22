export { VoiceError, isVoiceError, type VoiceErrorCode } from "./errors";
export { loadSpeechKeys, envPrefix, memorialSlots, isMemorialSlot, type SpeechKey, type SpeechProvider } from "./keys";
export { FallbackKeyStateStore, MemoryKeyStateStore, RedisKeyStateStore, liveKeyStateStore, type KeyStateStore, type KeyScope } from "./state";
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
export {
  createSynthesiser,
  MAX_SYNTHESIS_CHARS,
  synthesiseSpokenPcmLive,
  type Synthesiser,
  type SpeakOptions,
  type SynthesiseSpokenPcmLiveOptions,
  type SynthesiseSpokenPcmLiveResult,
} from "./tts";
export {
  BREATH_GROUP_MAX_CHARS,
  BREATH_GROUP_MAX_WORDS,
  normalizeSpeechText,
  splitSpeechChunks,
  splitSpeechSentences,
  type SpeechBoundary,
  type SpeechChunk,
} from "./sentences";
export { spokenText, type SpeechLanguage } from "./text-normalise";
export { speechCacheDigest, type SpeechCacheSettings } from "./cache-key";
export { createCloner, replicaLabelPrefix, type Cloner, type CloneRequest, type CloneResult } from "./clone";
export { evaluateClone, cloneRoundTripThresholds, DOD_VO4_TOKEN_BAR, type CloneEvaluation, type ProbeScore } from "./quality";
export {
  decideSpeakerCriterion,
  GENUINE_FLOOR_MIN_WINDOWS,
  SPEAKER_MIN_LIKENESS_LINES,
  SPEAKER_MIN_PROBE_MS,
  SPEAKER_SIMILARITY_FLOOR,
  type SpeakerCriterionDecision,
  type SpeakerLineScore,
  type SpeakerUnmeasuredReason,
  type SpeakerVerifier,
} from "./speaker";
export {
  REFERENCE_CHUNK_MS,
  heldOutWindowsOfLength,
  scoreHeldOutWindows,
  trainingReferenceWavs,
  wavDurationMs,
} from "./speaker-cloud";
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
  HELD_OUT_MIN_MS_VI,
  heldOutMinMsFor,
  minCloneSpeechMsFor,
  MIN_CLONE_SPEECH_MS,
  MIN_SAMPLE_SPEECH_MS,
  SPEAKER_WINDOW_MS,
  referenceClean,
  selectCleanCut,
  cutRefusal,
  needsSubjectChoice,
  subjectRanges,
  type CleanCut,
  type CutCandidate,
  type HeldOutSource,
  type CutSpan,
  type HeldOutPiece,
  type SpeakerSpan,
} from "./cut";
export {
  TARGET_LUFS,
  TARGET_TRUE_PEAK_DBTP,
  catmull,
  kWeightHighPass,
  kWeightShelf,
  measureLoudness,
  normaliseLoudness,
  truePeakDbtp,
  type Biquad,
  type LoudnessReading,
  type NormalisedAudio,
} from "./loudness";
export {
  STREAM_ANCHOR_MS,
  STREAM_DEFAULT_SAMPLE_RATE,
  STREAM_DEFAULT_TRUE_PEAK_CEILING_DBTP,
  STREAM_INITIAL_MAX_GAIN_DB,
  STREAM_INITIAL_MIN_GAIN_DB,
  STREAM_MAX_GAIN_DB,
  STREAM_MAX_SLEW_DB_PER_SEC,
  STREAM_MIN_GAIN_DB,
  StreamingLoudnessNormaliser,
  type StreamingLoudnessOptions,
  type StreamingLoudnessStats,
} from "./loudness-stream";
export { CLAUSE_GAP_MS, renderPlaybackWav, SENTENCE_GAP_MS, speechSegments, SPLIT_CROSSFADE_MS, type PlaybackWav, type SpeechSegment } from "./playback-level";
export { setProbeDecodeLogger, speakerWavFromProbe, type ProbeDecodeReason } from "./audio/probe-wav";
export {
  FISH_DEFAULT_MEMORIAL_MODEL,
  FISH_FREE_MEMORIAL_MODEL,
  FISH_FREE_MODEL,
  FISH_MEMORIAL_MODELS,
  FISH_PAID_MEMORIAL_MODELS,
  FISH_PAID_MODEL,
  FISH_PCM_DEFAULT_SAMPLE_RATE,
  fishLatencyFor,
  fishPaidAllowed,
  fishTtsPcmStream,
  memorialFishModels,
  MEMORIAL_FISH_CHUNK_LENGTH,
  MEMORIAL_FISH_LATENCY,
  assertMemorialFishModel,
  isFishMemorialModel,
  memorialFishPlayback,
  type FishMemorialModel,
  type FishSample,
  type FishTtsOptions,
  type FishTtsPcmStreamOptions,
  type FishTtsPcmStreamResult,
} from "./providers/fish";
export {
  FISH_WS_DEFAULT_MIN_CHUNK_LENGTH,
  FISH_WS_LIVE_URL,
  fishTtsLiveWs,
  type FishTtsLiveWsOptions,
  type FishTtsLiveWsResult,
  type FishWebSocketCtor,
  type FishWebSocketEvent,
  type FishWebSocketLike,
} from "./providers/fish-ws";
export { chooseFishModel, medianMs, resolveFishModel, type FishModelCandidate } from "./fish-model";
export { elevenSubscription, type ElevenCapability } from "./providers/elevenlabs";
export {
  MINIMAX_DEFAULT_TTS_MODEL,
  MINIMAX_MAX_CHARS,
  assertBenchVoiceId,
  baseRespError,
  classifyBaseResp,
  looksVietnamese,
  minimaxBaseUrl,
  minimaxCreateVoice,
  minimaxDeleteVoice,
  minimaxListCloned,
  minimaxProbe,
  minimaxTts,
  type MiniMaxCloneOptions,
  type MiniMaxProbe,
  type MiniMaxTtsOptions,
} from "./providers/minimax";
export {
  formatVoiceRef,
  parseVoiceRef,
  type AudioInput,
  type Transcript,
  type TranscriptWord,
  type SynthesisOutput,
  type VoiceRef,
} from "./types";
export {
  AI_DISCLOSURE,
  IPTC_TRAINED_ALGORITHMIC_MEDIA,
  WAV_STREAM_PLACEHOLDER_SIZE,
  aiProvenanceHeaders,
  contentCredentialsJson,
  finaliseStreamedWav,
  generatorTag,
  mp3WithAiProvenance,
  readWavInfoTags,
  tagSynthesisedAudio,
  wavStreamHeaderWithAiProvenance,
  wavWithAiProvenance,
  type AiProvenanceInput,
  type SynthesisGenerator,
  type SynthesisProvenanceInput,
  type SynthesisedAudio,
} from "./provenance";
export * from "./audio/index";
export * from "./metrics/index";
