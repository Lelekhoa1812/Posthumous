/**
 * Starting parameters from BUILD.md §7 and ai-architecture §4. They are tuneable, not guarantees.
 * Rescore multipliers apply to the reciprocal-rank score. 1 leaves the score unchanged.
 * A subject-authored hit on a question addressed to the subject is multiplied by `subjectAuthoredWhenAddressed`.
 * A unit whose time range overlaps the query time range is multiplied by `timeOverlap`.
 * When the query contains Vietnamese diacritics, a unit whose text contains each of those NFC-lowercased
 * tokens as a whole word is multiplied by `toneExact`. `app.search_norm` has already folded tones together.
 * All three can apply. The product is the final score.
 */
export const RRF_K = 60;

export const RESCORE_WEIGHTS = {
  subjectAuthoredWhenAddressed: 1.35,
  timeOverlap: 1.2,
  toneExact: 1.25,
} as const;

/** Top rows taken from each path before fusion on exact-scan snapshots (<= 2,000 units). Sized so claim-dense corpora still surface distinct segments. */
export const PER_PATH_LIMIT = 60;

/** Top rows taken from each path on large HNSW snapshots (> 2,000 units) so `v_over = limit * 4 = 120` stays aligned with `hnsw.ef_search = 100` (< 60 ms p95 at 10k). */
export const PER_PATH_LIMIT_HNSW = 30;

/** `word_similarity` floor. The trigram operator `<%` reads this from `pg_trgm.word_similarity_threshold`. */
export const TRIGRAM_THRESHOLD = 0.3;

/**
 * Embedded packable units at or below this count use exact distance inside `app.retrieve_candidates`.
 * The function owns the choice. This constant only labels the trace.
 */
export const EXACT_VECTOR_LIMIT = 2_000;

/** Values applied inside `app.retrieve_candidates`. The function writes the caller's values back before returning. */
export const HNSW_EF_SEARCH = 100;
export const HNSW_ITERATIVE_SCAN = "relaxed_order";
export const HNSW_MAX_SCAN_TUPLES = 20_000;

/** Halfvec width of the partial HNSW indexes in migration 0016. HNSW on `vector` stops at 2000. */
export const EMBEDDING_HALFVEC_DIMS = 2048;

/** Pack target. The budget is the hard stop; the max is the hard cap. Fewer than the min is allowed when the budget or the candidate list runs out. */
export const PACK_MIN = 8;
export const PACK_MAX = 12;
export const TOKEN_BUDGET = 4_800;

/** English token estimate is chars/4. Vietnamese token estimate is chars/3. */
export const EN_CHARS_PER_TOKEN = 4;
export const VI_CHARS_PER_TOKEN = 3;

/** Max units kept from one asset after fusion. */
export const DIVERSITY_CAP = 3;

/**
 * Folded address tokens. A question that contains one of these is treated as addressed to the subject.
 * Surface forms: you, your, yours, you're, bà, ba, bố, mẹ, má, ông, cô, chú, bác, dì, anh, chị, em, cha, ngoại, nội.
 */
export const SUBJECT_ADDRESS_TERMS = [
  "you",
  "your",
  "yours",
  "youre",
  "ba",
  "bo",
  "ma",
  "ong",
  "co",
  "chu",
  "bac",
  "di",
  "anh",
  "chi",
  "em",
  "cha",
  "ngoai",
  "noi",
] as const;
