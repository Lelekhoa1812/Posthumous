export {
  PRIOR_SEGMENT_DIVERSITY_PENALTY,
  analyzeCandidate,
  applyPriorSegmentPenalty,
  explainRetrieval,
  retrieve,
  hopFirstBudgetMs,
} from "./retrieve";
export type { RetrieveOptions, RetrievalPlans, RetrievalTimings, RetrievalTrace, StatementSample } from "./retrieve";
export {
  HISTORY_TURNS,
  isContextDependent,
  priorSegmentIdsFrom,
  priorSpokenQuotes,
  priorTurnsFrom,
  retrievalText,
  type PriorTurn,
  type PriorTurnRow,
} from "../context";
export {
  applyDiversity,
  collapseClaimsIntoWindows,
  compactPathRanks,
  compareScore,
  estimateTokens,
  packUnits,
  reciprocalRankFusion,
  rescoreUnits,
  selectVectorMode,
} from "./fusion";
export type { FusionUnit, PathName, PathRanks } from "./fusion";
export { addressesSubject, extractOrTerms, foldSearch, toneContentTokens } from "./terms";
export {
  DIVERSITY_CAP,
  EMBEDDING_HALFVEC_DIMS,
  EN_CHARS_PER_TOKEN,
  EXACT_VECTOR_LIMIT,
  HNSW_EF_SEARCH,
  HNSW_ITERATIVE_SCAN,
  HNSW_MAX_SCAN_TUPLES,
  PACK_MAX,
  PACK_MIN,
  PER_PATH_LIMIT,
  RESCORE_WEIGHTS,
  RRF_K,
  SUBJECT_ADDRESS_TERMS,
  TOKEN_BUDGET,
  TRIGRAM_THRESHOLD,
  VI_CHARS_PER_TOKEN,
} from "./constants";
