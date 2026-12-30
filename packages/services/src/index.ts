export { ServiceError } from "./errors";
export { recordTurnFeedback, type TurnFeedbackInput } from "./turn-feedback";
export { keeperSignals, setVisitMemory, storyPrompt, visitMemory, type KeeperSignal, type StoryPrompt, type VisitMemory } from "./listener";
export type { ServiceErrorCode } from "./errors";
export type { ServiceActor, ServiceOpts } from "./types";
export { hashRequest, canonicalJson } from "./hash";
export { mapPgError } from "./pg-errors";
export {
  assertStepUpFresh,
  requestStepUp,
  setStepUpSender,
  setStepUpTestSender,
  stepUpAttemptsLeft,
  verifyStepUp,
  type StepUpSender,
} from "./step-up";
export {
  beginPasskeyRegistration,
  beginPasskeyStepUp,
  finishPasskeyRegistration,
  finishPasskeyStepUp,
  listPasskeys,
  relyingPartyFromEnv,
  revokePasskey,
} from "./passkeys";

export { createWorkspace, listMyWorkspaces } from "./workspaces";
export { createSubject, getSubject, transitionSubject } from "./subjects";
export {
  acceptFamilyInvitation,
  acceptInvitation,
  createFamilyInvitation,
  createInvitation,
  peekInvitation,
  revokeInvitation,
} from "./invitations";
export { createGrant, revokeGrant, listGrants } from "./grants";
export { recordConsentEvent, getConsentState } from "./consent";
export { revokeMembership, listMembers } from "./memberships";
export {
  getListenerGate,
  leaveMemorial,
  listAudiences,
  listPeople,
  recordListenerDisclosure,
  removeFromMemorial,
  stopTalk,
} from "./people";
export { openCase, openDisputeCase, recordDecision } from "./authority-cases";
export {
  loadPersonaStudio,
  personaEligibility,
  approvePersona,
  buildPersonaDraft,
  previewPersona,
  type PersonaCoverage,
  type PersonaPreview,
  type PersonaProfileView,
  isStewardRole,
  type PersonaStudioView,
  type PersonaVersionView,
  type PersonaEligibility,
  type PersonaEligibilityReason,
} from "./persona-studio";
export {
  loadExecutorConsole,
  grantStatus,
  lifecycleControls,
  toGrantView,
  type ExecutorConsoleView,
  type AuthorityCaseView,
  type GrantView,
} from "./executor-console";
export {
  REPORT_OPEN_CAP_PER_DAY,
  assertReportCapacity,
  closeReport,
  fileReport,
  listMemorialJobs,
  listReports,
  toJobMetadata,
  type CloseReportResponse,
  type ReportListItem,
  type ReportResponse,
} from "./safety";
export { attestDeath, openPosthumousMemorial } from "./posthumous";
export { createMemorial, getMemorial, listMemorials } from "./memorials";
export {
  MAX_SAMPLE_BYTES,
  MAX_SAMPLE_MS,
  MIN_CLONE_SPEECH_MS,
  RECOMMENDED_CLONE_SPEECH_MS,
  acceptVoiceCut,
  activateVoice,
  addVoiceSample,
  chooseCloneSamples,
  computeCalibratedGainDb,
  configureVoiceRuntimeForTests,
  confirmVoiceTerms,
  createVoiceReplica,
  deleteVoice,
  deleteVoiceSample,
  getVoiceCutPlayback,
  getVoiceOverview,
  previewVoice,
  readVoiceCutAudio,
  recordHeirAttestation,
  recordPreviewEnded,
  revokeHeirAttestation,
  setSubjectSpeaker,
  speakerClip,
  suspendVoice,
} from "./voice";
export { BUILD_STALE_MS, DELETE_STALE_MS, reconcileVoiceReplicas, type VoiceReconcileResult } from "./voice-reconcile";
export { SPEAKER_MODEL_OBJECT_KEY, ensureSpeakerVerifier } from "./voice-speaker";
export { addStory, decideStory, listReview, publishSnapshot, restrictClaim } from "./memory";
export {
  EXTRACTION_DRAIN_DEFAULT_LIMIT,
  EXTRACTION_DRAIN_GRACE_SECONDS,
  EXTRACTION_DRAIN_MAX_LIMIT,
  buildStorySnapshot,
  configureStoriesRuntimeForTests,
  drainPendingExtractions,
  extractStory,
  getStoryDesk,
  hideStoryClaim,
  indexJobsByAssetId,
  publishStorySnapshot,
  readStoryCard,
  readStoryReview,
  submitStory,
  submitStoryReview,
  type ExtractionDrainResult,
} from "./stories";
export {
  admitTalkTurn,
  cancelTalkTurn,
  closeTalk,
  configureTalkRuntimeForTests,
  getTalkGate,
  loadSession,
  openTalk,
  readTalkSource,
  restoreTalkSession,
  restoreTalkTurns,
  runTalkTurn,
  speculateTalkTurn,
  talkErrorCode,
  transcribeTalk,
} from "./talk";
export {
  readTalkOriginalClip,
  speakTalkCue,
  speakTalkLine,
  streamTalkLinePcm,
  type TalkLineAudio,
  type TalkLinePcmStream,
  type TalkOriginalClipAudio,
} from "./talk-voice";
export {
  TALK_TRANSCRIBE_MODEL,
  TALK_TRANSCRIBE_TOKEN_TTL_S,
  configureTalkTranscribeForTests,
  issueTalkTranscribeToken,
  type TalkTranscribeTestRuntime,
  type TalkTranscribeToken,
  type TalkTranscribeTokenIssuer,
} from "./talk-transcribe";
export {
  TALK_PREFETCH_MAX_ENTRIES,
  TALK_PREFETCH_MIN_WORDS,
  TALK_PREFETCH_MAX_CHARS,
  TALK_PREFETCH_TTL_MS,
  TalkPrefetchRequestSchema,
  clearPrefetchCacheForTests,
  configureTalkPrefetchForTests,
  consumePrefetchedTalkContext,
  normalisePrefetchText,
  prefetchCacheKey,
  prefetchTalkContext,
  type PrefetchedTalkContext,
  type TalkPrefetchRequest,
  type TalkPrefetchResponse,
  type TalkPrefetchTestRuntime,
  type WarmTalkContext,
} from "./talk-prefetch";
export {
  SPECULATION_MAX_ENTRIES,
  SPECULATION_TTL_MS,
  awaitSpeculation,
  cancelSpeculativePlan,
  normaliseQuestion,
  resetSpeculationForTests,
  speculationKey,
  speculationStats,
  startSpeculativePlan,
  takeSpeculativePlan,
  type SpeculationInput,
  type SpeculationStats,
} from "./talk-speculate";
export { encodeHeartbeat, encodeSse, TALK_HEARTBEAT_MS, TALK_MAX_DURATION_S } from "./talk-sse";
export type { TalkGate } from "@posthumous/contracts";
export {
  decideExportDownload,
  effectiveExportScope,
  exportAuthorityFor,
  exportConsentLive,
  exportStateAt,
  exportStatusAt,
  exportViewFrom,
  failOwnExport,
  getExport,
  isInFlightStale,
  issueExportDownload,
  listExports,
  requestExport,
  type DownloadDecision,
  type ExportAuthority,
  type ExportRowLike,
} from "./exports";
export {
  buildSubjectExportArchive,
  claimExportForBuild,
  collectSubjectRows,
  markExportFailed,
  type ExportBuildOutcome,
  type ExportClaimOutcome,
  type ExportJobInput,
} from "./export-build";
export { ExportBuildError, assembleSubjectArchive, planSubjectExport, safeArchiveFilename, writeZip, type ArchiveEntry, type ExportPlan, type ExportSourceRows } from "./export-archive";
export { expireDueExports } from "./export-expiry";
export {
  ERASURE_TASK_ORDER,
  RequestSubjectErasureSchema,
  configureErasureRuntimeForTests,
  listSubjectErasures,
  requestSubjectErasure,
  retryRetryableFailedErasures,
  runErasureDag,
  type ErasureDagDb,
  type ErasureDagResult,
  type ErasureJobScope,
  type ErasureRequestView,
  type ErasureStorageDeleter,
  type ErasureStorageLister,
  type ErasureTaskStage,
  type ErasureTaskView,
  type ErasureTestRuntime,
  type ErasureVoiceRemover,
  type RequestSubjectErasureInput,
  type RequestSubjectErasureResult,
  type RetryFailedErasuresOptions,
  type RetryFailedErasuresResult,
} from "./erasure";
export {
  GetMemorialUsageSummarySchema,
  MemorialUsageSummarySchema,
  getMemorialUsageSummary,
  type GetMemorialUsageSummaryInput,
  type MemorialUsageSummary,
} from "./usage";
export {
  abortUpload,
  completeUpload,
  createUpload,
  getAssetStatus,
  type AssetStatusView,
  listUploadParts,
  signUploadParts,
  type CompletedUpload,
  type UploadPartsView,
} from "./uploads";
export { configureUploadStorageForTests, type UploadStorage } from "./upload-storage";
export {
  acceptUpload,
  decideUpload,
  getUploadFileLink,
  listUploads,
  type IntakeResult,
  type UploadListItem,
  type UploadListView,
} from "./upload-intake";
