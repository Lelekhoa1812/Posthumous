/**
 * Types, turn-taking constants and gate thresholds for offline conversation
 * evaluation cassettes (E1 end-of-turn + E5 Full-Duplex-Bench interruption
 * and backchannel behaviour).
 *
 * Constants mirror Posthumous's browser Endpointer (`apps/web/src/lib/talk/endpoint.ts`)
 * and bilingual false-barge-in classifier (`apps/web/src/lib/talk/false-barge-in.ts`).
 */

/** Frame period emitted by the 16 kHz browser VAD (512 samples). */
export const FRAME_MS = 32;

/** At or above this probability a frame is treated as voiced speech. */
export const SPEECH_PROB = 0.6;
/** Between this and SPEECH_PROB a frame is hesitant: neither voiced nor silent. */
export const HOVER_PROB = 0.3;
/** Continuous voiced duration required before a new user turn opens. */
export const ONSET_MS = 120;
/**
 * Frame RMS loudness floor (full scale 1.0, ~-48 dBFS) below which voiced frames
 * cannot open a new turn while the memorial is silent.
 */
export const ONSET_RMS_FLOOR = 0.004;
/**
 * Continuous voiced duration above BARGE_IN_RMS_FLOOR and after BARGE_IN_GRACE_MS
 * that confirms an interruption of the memorial's voice.
 */
export const BARGE_IN_MS = 500;
/** Voiced duration that ducks (lowers) the memorial's voice while unconfirmed. */
export const BARGE_IN_DUCK_MS = 250;
/** Grace window after agent playback begins so echo cancellation can converge. */
export const BARGE_IN_GRACE_MS = 1000;
/** Frame RMS loudness floor (~-42 dBFS) required to interrupt active playback. */
export const BARGE_IN_RMS_FLOOR = 0.008;
/** Single-frame VAD dips tolerated mid-word inside an interruption run. */
export const BARGE_IN_GAP_FRAMES = 1;
/** Voiced run below BLIP_MS and BLIP_FRAMES is dropped as a non-speech blip. */
export const BLIP_MS = 250;
export const BLIP_FRAMES = 2;
/** Standard trailing silence window that closes a completed turn. */
export const SILENCE_END_MS = 1500;
/** Stretched silence window for short utterances or hesitant/reminiscing pauses. */
export const HESITANT_END_MS = 2800;
/** Silence duration that emits an endCandidate for optional model verdicts. */
export const CANDIDATE_MS = 400;
/** Silence window held open after an explicit "incomplete" turn verdict. */
export const INCOMPLETE_END_MS = 5000;
/** Utterances shorter than this use the stretched HESITANT_END_MS window. */
export const SHORT_UTTERANCE_MS = 1500;
/** Number of hesitant frames in a pause required to engage HESITANT_END_MS. */
export const HESITATION_FRAMES = 2;
/** Hard upper bound on a single user turn (matches server transcription cap). */
export const MAX_UTTERANCE_MS = 60_000;
/** Longest a held barge-in waits for a transcript before confirming stop. */
export const HOLD_MAX_MS = 6000;
/**
 * Deterministic local audio-buffer drain latency after barge-in confirmation
 * (one VAD frame = 32 ms, modelling local PCM flush / pause call).
 */
export const DEFAULT_PLAYBACK_STOP_LATENCY_MS = FRAME_MS;

/** Hard offline conversation quality gate thresholds (E1 + E5). */
export const CONVERSATION_GATE_THRESHOLDS = {
  eotFalseCutoffEnMax: 0.03,
  eotFalseCutoffViMax: 0.03,
  bargeInStopP95MaxMs: 300,
  backchannelFalseBargeInMax: 0.05,
  backchannelResumeRateMin: 0.95,
  noiseFalseOnsetMax: 0,
} as const;

export type ConversationLanguage = "en" | "vi";

export type CassetteCategory =
  | "normal_turn"
  | "hesitation"
  | "short_utterance"
  | "backchannel"
  | "interruption"
  | "noise"
  | "echo_grace";

export type BenchmarkRef = "E1" | "E5";

/** Ground-truth activity for each 32 ms frame in an offline cassette. */
export type FrameTruth = "speech" | "hesitant" | "silence" | "backchannel" | "interrupt" | "noise" | "echo";

export type AudioFrame = {
  tMs: number;
  speechProb: number;
  rms: number;
  truth: FrameTruth;
};

/** Scripted streaming partial transcript delivered relative to barge-in confirmation. */
export type PartialTranscriptEvent = {
  afterBargeInMs: number;
  text: string;
};

export type CassetteExpectation = {
  /** True when the cassette carries a user turn that must close cleanly. */
  expectTurnCompletion?: boolean;
  /** True when any turnEnded before the final speech frame is a false cut-off. */
  forbidEarlyCutoff?: boolean;
  /** True when active agent playback must continue or resume without stopping. */
  expectAgentResume?: boolean;
  /** True when active agent playback must stop after barge-in confirmation. */
  expectPlaybackStop?: boolean;
  /** True when no speechStart event may be emitted. */
  forbidSpeechStart?: boolean;
  /** True when no confirmed barge-in may stop playback. */
  forbidBargeIn?: boolean;
};

/** One deterministic offline conversation evaluation cassette. */
export type ConversationCassette = {
  id: string;
  language: ConversationLanguage;
  category: CassetteCategory;
  benchmarkRef: BenchmarkRef;
  agentSpeaks: boolean;
  agentStartMs?: number;
  frames: readonly AudioFrame[];
  /**
   * Scripted partial transcripts used only inside the offline state machine.
   * Never written to reports or logs (Invariant 7).
   */
  partialTranscripts?: readonly PartialTranscriptEvent[];
  /**
   * Scripted final transcript used only inside the offline state machine.
   * Never written to reports or logs (Invariant 7).
   */
  finalTranscript?: string;
  /** Deterministic local audio stop latency in ms after barge-in confirmation. */
  playbackStopLatencyMs?: number;
  expectation: CassetteExpectation;
};

/**
 * Optional policy overrides for the pure turn-taking state machine.
 * Production evaluation always uses the default Posthumous constants;
 * unit tests may pass overrides to verify regression detection.
 */
export type TurnTakingPolicy = {
  speechProb?: number;
  hoverProb?: number;
  onsetMs?: number;
  onsetRmsFloor?: number;
  bargeInMs?: number;
  bargeInDuckMs?: number;
  bargeInGraceMs?: number;
  bargeInRmsFloor?: number;
  bargeInGapFrames?: number;
  blipMs?: number;
  blipFrames?: number;
  silenceEndMs?: number;
  hesitantEndMs?: number;
  candidateMs?: number;
  incompleteEndMs?: number;
  shortUtteranceMs?: number;
  hesitationFrames?: number;
  maxUtteranceMs?: number;
  holdMaxMs?: number;
  playbackStopLatencyMs?: number;
  /** When true, disables bilingual backchannel classification so every barge-in stops playback. */
  treatBackchannelsAsBargeIn?: boolean;
};

export type EndpointState = "idle" | "speaking" | "trailing-silence" | "ended";

export type TurnEndReason = "silence" | "max_length" | "model";

export type EndpointEvent =
  | { type: "frame"; tMs: number; speechProb: number; rms?: number }
  | { type: "agentSpeakingStart"; tMs: number; positionMs?: number }
  | { type: "agentSpeakingStop"; tMs: number }
  | { type: "turnVerdict"; tMs: number; complete: boolean };

export type EndpointOutput =
  | { type: "speechStart"; tMs: number; startMs: number }
  | { type: "bargeIn"; tMs: number; startMs: number; agentPositionMs: number }
  | { type: "bargeInDuck"; tMs: number; startMs: number }
  | { type: "bargeInCleared"; tMs: number }
  | { type: "endCandidate"; tMs: number; startMs: number; endMs: number }
  | { type: "turnEnded"; tMs: number; startMs: number; endMs: number; speechMs: number; reason: TurnEndReason }
  | { type: "turnDropped"; tMs: number; startMs: number; reason: "blip" };

export type PlaybackOutcome = "not_applicable" | "continued" | "resumed" | "stopped";

/**
 * Per-scenario summary written to reports. Contains IDs, categories, booleans
 * and numeric measurements only — never transcripts or personal data.
 */
export type ScenarioOutcome = {
  id: string;
  language: ConversationLanguage;
  category: CassetteCategory;
  benchmarkRef: BenchmarkRef;
  passed: boolean;
  failureReasons: string[];
  speechStarts: number;
  turnEnds: number;
  earlyCutoffs: number;
  eotLatencyMs: number | null;
  bargeInDetected: boolean;
  bargeInDuckMs: number | null;
  bargeInConfirmedMs: number | null;
  bargeInStopFromConfirmationMs: number | null;
  bargeInStopFromOnsetMs: number | null;
  playbackOutcome: PlaybackOutcome;
  falseBargeIn: boolean;
  noiseFalseOnset: boolean;
};

export type RateSummary = {
  numerator: number;
  denominator: number;
  rate: number | null;
};

export type ConversationMetrics = {
  totalScenarios: number;
  byLanguage: Record<ConversationLanguage, number>;
  byCategory: Record<CassetteCategory, number>;
  eotFalseCutoffEn: RateSummary;
  eotFalseCutoffVi: RateSummary;
  eotCompletionEn: RateSummary;
  eotCompletionVi: RateSummary;
  eotLatencyMs: {
    n: number;
    p50: number | null;
    p95: number | null;
    max: number | null;
  };
  bargeIn: {
    total: number;
    detected: number;
    stopped: number;
    detectedRate: number | null;
    stopFromConfirmationP50Ms: number | null;
    stopFromConfirmationP95Ms: number | null;
    stopFromConfirmationMaxMs: number | null;
    stopFromOnsetP50Ms: number | null;
    stopFromOnsetP95Ms: number | null;
    stopFromOnsetMaxMs: number | null;
  };
  backchannel: {
    total: number;
    enTotal: number;
    viTotal: number;
    falseBargeIns: number;
    falseBargeInRate: number | null;
    resumed: number;
    resumeRate: number | null;
  };
  noise: {
    total: number;
    falseOnsets: number;
    falseBargeIns: number;
  };
};

export type ConversationGateStatus = "pass" | "fail" | "not_measured";

export type ConversationGateResult = {
  id: string;
  hard: boolean;
  required: boolean;
  status: ConversationGateStatus;
  threshold: string;
  detail: string;
};

export type ConversationFailure = {
  id: string;
  language: ConversationLanguage;
  category: CassetteCategory;
  benchmarkRef: BenchmarkRef;
  reasons: string[];
};

export type ConversationReport = {
  suite: "conversation";
  datasetId: string;
  datasetVersion: string;
  mode: "cassette" | "diagnostic";
  offline: true;
  gatesApply: boolean;
  gitSha: string;
  generatedAt: string;
  scenarios: number;
  metrics: ConversationMetrics;
  gates: ConversationGateResult[];
  hardFailed: boolean;
  failures: ConversationFailure[];
  results: ScenarioOutcome[];
};
