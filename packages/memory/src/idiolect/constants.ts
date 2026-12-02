/**
 * Idiolect fidelity thresholds (research_notes/idiolect_modelling.md §1): ~1,400 words showed signal;
 * below ~1,500 words, rates only with a "not enough speech yet" state; 10k is literary tradition, not a product gate.
 */
export const FIDELITY_MIN_WORDS_NONE = 300;
export const FIDELITY_MIN_WORDS_LOW = 1_500;
export const FIDELITY_MIN_WORDS_MEDIUM = 5_000;
export const FIDELITY_MIN_SEGMENTS = 5;

export const DEFAULT_MIN_PHRASE_COUNT = 3;
/** ADR 0010 §3: a profile may list a phrase at the lower floor, but answers use it only at this floor. */
export const SIGNATURE_PHRASE_MIN_USES = 5;
export const SIGNATURE_PHRASE_MIN_SEGMENTS = 3;
export const PAUSE_GAP_MS = 200;

export const EN_FILLERS = [
  "well",
  "um",
  "uh",
  "like",
] as const;

/** Multi-word English fillers are matched as phrases. "well", "um", "uh" and a conditional "like" are single tokens. */
export const EN_FILLER_PHRASES = ["you know", "i mean", "sort of", "kind of"] as const;

/** Vietnamese discourse particles and fillers (P3-4). Demonstratives and kin words are not here. */
export const VI_FILLERS = [
  "à",
  "ừ",
  "ờ",
  "ừm",
  "thì",
  "mà",
  "nhé",
  "nha",
  "hen",
  "chắc là",
  "kiểu",
  "nói chung",
  "thật ra",
  "vậy đó",
  "đó",
] as const;

/** Counted as a filler only when it ends a sentence ("nhớ đó."), never as a demonstrative ("ngày đó"). */
export const VI_FILLER_SENTENCE_FINAL = ["đó"] as const;

/** Never counted as fillers, even if a list above or a future edit includes them. */
export const NON_FILLER_TOKENS = new Set<string>([
  // kin nouns and self/second-person pronouns
  "con", "mẹ", "má", "ba", "bố", "bà", "ông", "anh", "chị", "em", "cháu", "cô", "chú", "bác", "dì",
  "tôi", "mình", "tao", "tui", "bạn",
  // demonstratives
  "này", "kia", "đây", "đấy", "ấy",
]);

export const EN_DISCOURSE = ["anyway", "so", "mind you", "of course"] as const;
/** Sentence openers ("Hồi đó, ...") and closers ("..., nhé") are discourse markers. */
export const VI_OPENERS = ["hồi đó", "ngày xưa"] as const;
export const VI_DISCOURSE = ["mà", "thôi", "nhé", "nhỉ", "đấy", "cơ", "á", "ha", ...VI_OPENERS] as const;

export const EN_ADDRESS = ["love", "sweetheart", "mate", "darling", "dear"] as const;
export const VI_ADDRESS = ["con", "mẹ", "bà", "ông", "anh", "chị", "em", "chú", "cô", "bác"] as const;

export const EN_SELF = ["i", "me", "my", "mine", "myself"] as const;
export const VI_SELF = ["tôi", "mẹ", "bà", "mình", "tao", "tui", "em", "cháu"] as const;

export const EN_MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

export const EN_STOP = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "with",
  "by",
  "from",
  "as",
  "is",
  "was",
  "are",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "must",
  "shall",
  "can",
  "this",
  "that",
  "these",
  "those",
  "it",
  "its",
  "i",
  "you",
  "he",
  "she",
  "we",
  "they",
  "my",
  "your",
  "his",
  "her",
  "our",
  "their",
  "not",
  "no",
  "so",
  "if",
  "then",
  "than",
  "too",
  "very",
  "just",
  "about",
  "into",
  "over",
  "after",
  "before",
  "up",
  "down",
  "out",
  "off",
]);

export const VI_STOP = new Set([
  "và",
  "là",
  "của",
  "một",
  "có",
  "không",
  "đã",
  "được",
  "trong",
  "với",
  "cho",
  "từ",
  "đến",
  "khi",
  "mà",
  "này",
  "đó",
  "những",
  "các",
  "thì",
  "cũng",
  "rất",
  "như",
  "về",
  "ra",
  "vào",
  "lại",
  "nữa",
  "đây",
  "ấy",
]);

/** Very common phrases used only to shrink background-weighted scores (not emitted). */
export const BACKGROUND_PHRASE_FREQ: Record<string, number> = {
  "i think": 1000,
  "you know": 800,
  "thank you": 900,
  "i hope": 700,
  "it was": 600,
  "tôi nghĩ": 1000,
  "cảm ơn": 900,
  "tôi muốn": 700,
  "không biết": 600,
  "in the": 1200,
  "to the": 1100,
  "of the": 1100,
  "và tôi": 800,
};

export const VI_FUNCTION_HINTS = new Set([
  ...VI_STOP,
  "là",
  "ơi",
  "ạ",
  "nhé",
  "nhỉ",
  "mà",
  "thì",
  "đấy",
  "cơ",
  "á",
  "ha",
  "vâng",
  "dạ",
  "rồi",
  "nhưng",
]);