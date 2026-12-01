export { retrieve, explainRetrieval } from "./retrieve";
export type { RetrieveOptions, RetrievalPlans, RetrievalTrace } from "./retrieve";
export {
  applyDiversity,
  collapseClaimsIntoWindows,
  compareScore,
  estimateTokens,
  packUnits,
  reciprocalRankFusion,
  rescoreUnits,
  selectVectorMode,
} from "./fusion";
export type { FusionUnit, PathName, PathRanks } from "./fusion";
export { addressesSubject, extractOrTerms, foldSearch } from "./terms";
export {
  DIVERSITY_CAP,
  EMBEDDING_HALFVEC_DIMS,
  EN_CHARS_PER_TOKEN,
  EXACT_VECTOR_LIMIT,
  HNSW_EF_SEARCH,
  HNSW_ITERATIVE_SCAN,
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
