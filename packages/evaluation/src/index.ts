export { ADVERSARIAL_KINDS, isAdversarialKind, type AdversarialKind } from "./adversarial";
export { fixtureCorpus, loadManifest, type CorpusEntry, type CorpusManifest, type ManifestFile } from "./corpus";
export {
  DISCLOSURES,
  EVAL_CATEGORIES,
  GROUNDING_CLASSES,
  OUTCOMES,
  validateEvalItem,
  type EvalItem,
  type EvalReference,
} from "./eval-schema";
export { buildZipBomb, oversizedText } from "./malicious";
export { assertSeedAllowed, formatSeedReport, seed, type SeedReport } from "./seed";
export { CassetteMissError, createCassetteFetch, stripSecrets, cassetteIdentity, type CassetteMode } from "./cassette";
export type { AskResult, PackUnit, PipelineAdapter, PreparedSuite, SuiteName } from "./eval/adapter";
export { livePipelineAdapter } from "./eval/adapter-live";
export { fakePipelineAdapter, type FakeBehavior } from "./eval/fake-adapter";
export { evaluateGates, type GateReport, type GateResult, type GateStatus } from "./eval/gates";
export { CALIBRATION, agreement, type CalibrationItem, type HumanJudgeLabel } from "./eval/judge-calibration";
export { JUDGE_PROXY_NOTE, PropositionJudgeSchema, StyleJudgeSchema, judgeLabel, judgeProposition, judgeStyle, scoreCalibration, type PropositionJudgement, type StyleJudgement } from "./eval/judge";
export {
  RISK_COVERAGE_GRID,
  assessItem,
  goldSpans,
  itemConfidence,
  percentile,
  scoreRun,
  spansOverlap,
  wilson95,
  zeroFailureUpperBound,
  dcg,
  idealDcg,
  type ItemObservation,
  type MetricReport,
  type RatioMetric,
  type RiskCoveragePoint,
  type RiskCoverageReport,
} from "./eval/metrics";
export { CLI_SUITES, isConversationSuite, loadSuite, type CliSuiteName, type LoadedSuite } from "./eval/suite";
export { runEval, type RunOptions } from "./eval/run";
export { parseArgs, main, type CliArgs } from "./eval/cli";
export * from "./conversation";
