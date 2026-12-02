import { SUBJECT_ADDRESS_TERMS } from "./constants";

const ADDRESS = new Set<string>(SUBJECT_ADDRESS_TERMS);

/** Letters whose unaccent fold is not a combining mark. Matches the PostgreSQL unaccent dictionary for these. */
const SINGLE_FOLD: Record<string, string> = {
  đ: "d",
  Đ: "d",
  ð: "d",
  Ð: "d",
  ø: "o",
  Ø: "o",
  ł: "l",
  Ł: "l",
  æ: "ae",
  Æ: "ae",
  œ: "oe",
  Œ: "oe",
  ß: "ss",
  þ: "th",
  Þ: "th",
};

const FOLD_CHARS = /[đĐðÐøØłŁæÆœŒßþÞ]/g;
const MARKS = /\p{M}/gu;

/** Lowercase and strip diacritics. `đ` folds to `d`. This mirrors `app.search_norm` for query-term tests. */
export function foldSearch(text: string): string {
  const mapped = text.replace(FOLD_CHARS, (ch) => SINGLE_FOLD[ch] ?? ch);
  return mapped.normalize("NFD").replace(MARKS, "").toLowerCase();
}

/**
 * Terms for the OR-of-terms tsquery fallback. Order is first-seen. Tokens shorter than two characters are dropped.
 * The SQL path re-folds the raw query with `app.search_norm` so the index dictionary stays the source of truth.
 */
export function extractOrTerms(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of foldSearch(text).split(/[^a-z0-9]+/)) {
    if (tok.length < 2 || seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

/**
 * English question scaffolding. The candidate SQL ranks with ts_rank_cd under the simple config, which has no
 * stopwords and no IDF, so "what did you ... had ... up" outranks a rare content word such as "Sputnik".
 */
const EN_LEXICAL_STOP = new Set([
  "a", "about", "actually", "after", "again", "all", "also", "am", "an", "and", "any", "are", "as", "at",
  "be", "been", "before", "being", "but", "by", "can", "could", "did", "do", "does", "doing", "done", "even",
  "ever", "for", "from", "get", "got", "had", "has", "have", "having", "he", "her", "here", "him", "his",
  "how", "i", "if", "in", "into", "is", "it", "its", "just", "know", "me", "might", "much", "my", "of", "on",
  "or", "our", "out", "really", "recall", "remember", "said", "say", "she", "should", "so", "some", "tell",
  "than", "that", "the", "their", "them", "then", "there", "these", "they", "think", "this", "those", "to",
  "up", "us", "very", "was", "we", "were", "what", "when", "where", "which", "while", "who", "whom", "why",
  "will", "with", "would", "you", "your", "yours", "yourself",
]);

/**
 * Text for the lexical paths. English questions lose scaffolding words; other languages pass through unchanged,
 * since folded Vietnamese ("an", "me", "do") collides with English function words. Never returns an empty string.
 */
export function lexicalText(text: string, language: string): string {
  if (language !== "en") return text;
  const kept = text.split(/\s+/).filter((word) => {
    const bare = word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/['’]s$/u, "");
    return bare.length > 0 && !(/^[a-z]+$/.test(bare) && EN_LEXICAL_STOP.has(bare));
  });
  return kept.length > 0 ? kept.join(" ") : text;
}

const TONE_MARK = /[ăâêôơưđáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

/**
 * NFC-lowercased tokens that still carry a Vietnamese diacritic. Tokens shorter than two characters are dropped.
 * An empty list means the text has no tone to preserve, so rescore must not apply `toneExact`.
 */
export function toneContentTokens(text: string): string[] {
  const nfc = text.normalize("NFC").toLowerCase();
  if (!TONE_MARK.test(nfc)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of nfc.split(/[^\p{L}\p{N}]+/u)) {
    if (tok.length < 2 || seen.has(tok) || !TONE_MARK.test(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

/** True when the question speaks to the subject in the second person or with a kinship address term. */
/** "mẹ" (mother) is addressed only with its mark. Unmarked "me" is English ("tell me"), so it never addresses the subject. */
const VI_MOTHER = /(?<![\p{L}])mẹ(?![\p{L}])/iu;

export function addressesSubject(text: string): boolean {
  if (VI_MOTHER.test(text.normalize("NFC"))) return true;
  for (const tok of foldSearch(text).split(/[^a-z0-9]+/)) {
    if (ADDRESS.has(tok)) return true;
  }
  return false;
}
