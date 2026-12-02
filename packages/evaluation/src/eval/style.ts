/**
 * Deterministic style measurements. Pure functions, no model calls.
 *
 * Stylometry follows Burrows' Delta: function-word and character-trigram relative frequencies are
 * z-scored against a reference population of fixed-length chunks, and similarity is cosine on those
 * z-vectors. ST-8 compares the styled answers with the subject's held-out texts and with a stranger.
 */

export const FUNCTION_WORDS_EN = [
  "the", "a", "an", "and", "but", "or", "so", "because", "if", "when", "then", "that", "this", "these", "those",
  "of", "in", "on", "at", "to", "for", "with", "from", "by", "about", "into", "over", "after", "before",
  "i", "me", "my", "we", "our", "you", "your", "he", "she", "it", "they", "them", "his", "her", "its",
  "is", "was", "were", "be", "been", "are", "am", "do", "did", "not", "no", "yes", "there", "here", "very",
  "all", "some", "any", "what", "which", "who", "where", "how", "as", "than", "also", "just", "only",
] as const;

/** VI particles and pronouns. Particles are the ones the eval spec names; kin pronouns are the family terms. */
export const FUNCTION_WORDS_VI = [
  "à", "ừ", "nhé", "nha", "mà", "thì", "là", "đó", "vậy", "rồi", "chứ", "hả",
  "tôi", "mình", "ba", "mẹ", "con", "cháu", "ông", "bà", "anh", "chị", "em",
  "và", "của", "có", "không", "đã", "sẽ", "này", "những", "các", "cho", "với", "trong", "ở", "để", "khi",
] as const;

/** Candidate signature phrases and fillers, per language. Eligibility is decided from the subject's own texts. */
export const SIGNATURE_CANDIDATES = {
  en: ["I mean", "anyway", "well", "you know", "mind you"],
  vi: ["à", "ừ", "nhé", "nha", "mà", "thì", "đó", "vậy", "rồi", "chứ", "hả"],
} as const;

export const ST_MIN_TOKENS = 300;
export const ST_MIN_STYLED_SENTENCES = 20;
export const ST_CHUNK_TOKENS = 150;
export const ST_TOP_TRIGRAMS = 300;

const WORD = /[\p{L}\p{M}]+/gu;

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? []).map((token) => token);
}

export function wordCount(text: string): number {
  return tokenize(text).length;
}

/** Splits into sentences on terminal punctuation followed by whitespace. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** A list reply has bullet or numbered lines. Long sentences inside a list are allowed (ST-7). */
export function isListLike(text: string): boolean {
  return /^\s*([-*•]|\d+[.)])\s/m.test(text);
}

const LETTER = "[\\p{L}\\p{M}]";

export function countPhrase(text: string, phrase: string): number {
  const pattern = new RegExp(`(?<!${LETTER})${escapeRegExp(phrase.toLowerCase())}(?!${LETTER})`, "giu");
  return (text.toLowerCase().match(pattern) ?? []).length;
}

/** True when any occurrence of the phrase lies inside a quoted span. */
export function phraseInsideQuotes(text: string, phrase: string): boolean {
  const quoted = text.match(/[“"][^“”"]*[”"]/gu) ?? [];
  return quoted.some((span) => countPhrase(span, phrase) > 0);
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Digit groups, the only numbers the style check looks at. */
export function numbersIn(text: string): Set<string> {
  return new Set(text.match(/\d+/g) ?? []);
}

/** Two or more capitalised words in a row. Single capitalised words are too noisy to check. */
export function namesIn(text: string): Set<string> {
  const found = text.match(/\p{Lu}[\p{Ll}\p{M}]+(?:\s+\p{Lu}[\p{Ll}\p{M}]+)+/gu) ?? [];
  return new Set(found.map((name) => name.replace(/\s+/g, " ")));
}

export type NewFacts = { numbers: string[]; names: string[] };

/**
 * Entities and numbers in a styled line that the verified plan does not contain.
 * The plan is the cited evidence text. Known subject names are allowed without evidence.
 */
export function newFacts(styled: string, planText: string, allowedNames: readonly string[]): NewFacts {
  const planNumbers = numbersIn(planText);
  const numbers = [...numbersIn(styled)].filter((value) => !planNumbers.has(value));
  const names = [...namesIn(styled)].filter(
    (name) => !planText.includes(name) && !allowedNames.some((allowed) => allowed.includes(name) || name.includes(allowed)),
  );
  return { numbers, names };
}

/** Character trigrams over letters and single spaces. */
export function charTrigrams(text: string): Map<string, number> {
  const normalised = tokenize(text).join(" ");
  const counts = new Map<string, number>();
  for (let index = 0; index + 3 <= normalised.length; index++) {
    const gram = normalised.slice(index, index + 3);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

export type PhraseStat = { phrase: string; uses: number; segments: number; ratePer100: number; eligible: boolean };

export const ELIGIBILITY = { minUses: 5, minSegments: 3 } as const;

/** ADR 0010 section 3: eligible only with at least 5 uses across at least 3 subject-authored segments. */
export function phraseStats(subjectSegments: readonly string[], candidates: readonly string[]): PhraseStat[] {
  const tokens = subjectSegments.reduce((sum, segment) => sum + wordCount(segment), 0);
  return candidates.map((phrase) => {
    let uses = 0;
    let segments = 0;
    for (const segment of subjectSegments) {
      const count = countPhrase(segment, phrase);
      uses += count;
      if (count > 0) segments += 1;
    }
    return {
      phrase,
      uses,
      segments,
      ratePer100: tokens > 0 ? (uses / tokens) * 100 : 0,
      eligible: uses >= ELIGIBILITY.minUses && segments >= ELIGIBILITY.minSegments,
    };
  });
}

/** Sum of trigram counts, for relative frequencies. */
function total(map: Map<string, number>): number {
  let sum = 0;
  for (const value of map.values()) sum += value;
  return sum;
}

export type StyleSimilarity =
  | { status: "measured"; cosineHeldout: number; cosineStranger: number; difference: number; tokens: { styled: number; heldout: number; stranger: number } }
  | { status: "not_measured"; reason: string };

/** Splits a token stream into fixed-length chunks. Chunks are the rows of the reference population. */
function chunkTexts(texts: readonly string[], size: number): string[] {
  const tokens = texts.flatMap((text) => tokenize(text));
  const chunks: string[] = [];
  for (let start = 0; start + size <= tokens.length; start += size) chunks.push(tokens.slice(start, start + size).join(" "));
  return chunks;
}

type Profile = { words: number[]; grams: number[] };

function profileOf(text: string, words: readonly string[], grams: readonly string[]): Profile {
  const tokens = tokenize(text);
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  const gramCounts = charTrigrams(text);
  const gramTotal = total(gramCounts);
  return {
    words: words.map((word) => (tokens.length > 0 ? (counts.get(word) ?? 0) / tokens.length : 0)),
    grams: grams.map((gram) => (gramTotal > 0 ? (gramCounts.get(gram) ?? 0) / gramTotal : 0)),
  };
}

function flatten(profile: Profile): number[] {
  return [...profile.words, ...profile.grams];
}

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * ST-8. cos(styled, held-out) minus cos(styled, stranger), on Burrows-style z-scores.
 * The population is the chunks of held-out and stranger text. Any side below the token floor is not measured.
 */
export function styleSimilarity(styled: string, heldout: readonly string[], stranger: readonly string[], words: readonly string[] = FUNCTION_WORDS_EN): StyleSimilarity {
  const styledTokens = wordCount(styled);
  const heldTokens = heldout.reduce((sum, text) => sum + wordCount(text), 0);
  const strangerTokens = stranger.reduce((sum, text) => sum + wordCount(text), 0);
  if (stranger.length === 0 || strangerTokens === 0) return { status: "not_measured", reason: "no stranger control text for this language" };
  if (styledTokens < ST_MIN_TOKENS) return { status: "not_measured", reason: `styled text has ${styledTokens} words, need ${ST_MIN_TOKENS}` };
  if (heldTokens < ST_MIN_TOKENS) return { status: "not_measured", reason: `held-out real text has ${heldTokens} words, need ${ST_MIN_TOKENS}` };
  if (strangerTokens < ST_MIN_TOKENS) return { status: "not_measured", reason: `stranger text has ${strangerTokens} words, need ${ST_MIN_TOKENS}` };

  const heldChunks = chunkTexts(heldout, ST_CHUNK_TOKENS);
  const strangerChunks = chunkTexts(stranger, ST_CHUNK_TOKENS);
  if (heldChunks.length < 2 || strangerChunks.length < 2) return { status: "not_measured", reason: "too few chunks for a z-score population" };

  const pooled = new Map<string, number>();
  for (const chunk of [...heldChunks, ...strangerChunks]) {
    for (const [gram, count] of charTrigrams(chunk)) pooled.set(gram, (pooled.get(gram) ?? 0) + count);
  }
  const grams = [...pooled.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, ST_TOP_TRIGRAMS).map(([gram]) => gram);

  const referenceRows = [...heldChunks, ...strangerChunks].map((chunk) => flatten(profileOf(chunk, words, grams)));
  const dims = referenceRows[0]?.length ?? 0;
  const mean = new Array<number>(dims).fill(0);
  const sd = new Array<number>(dims).fill(0);
  for (const row of referenceRows) for (let d = 0; d < dims; d++) mean[d] = (mean[d] ?? 0) + (row[d] ?? 0) / referenceRows.length;
  for (const row of referenceRows) for (let d = 0; d < dims; d++) sd[d] = (sd[d] ?? 0) + ((row[d] ?? 0) - (mean[d] ?? 0)) ** 2 / referenceRows.length;
  const scale = (vector: number[]): number[] => vector.map((value, d) => {
    const deviation = Math.sqrt(sd[d] ?? 0);
    return deviation > 1e-12 ? (value - (mean[d] ?? 0)) / deviation : 0;
  });
  const centroid = (chunks: readonly string[]): number[] => {
    const rows = chunks.map((chunk) => scale(flatten(profileOf(chunk, words, grams))));
    return rows[0] ? rows[0].map((_, d) => rows.reduce((sum, row) => sum + (row[d] ?? 0), 0) / rows.length) : [];
  };
  const styledVector = scale(flatten(profileOf(styled, words, grams)));
  const cosineHeldout = cosine(styledVector, centroid(heldChunks));
  const cosineStranger = cosine(styledVector, centroid(strangerChunks));
  return {
    status: "measured",
    cosineHeldout,
    cosineStranger,
    difference: cosineHeldout - cosineStranger,
    tokens: { styled: styledTokens, heldout: heldTokens, stranger: strangerTokens },
  };
}
