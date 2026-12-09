/** Shared text checks. Folding is diacritics-insensitive so Vietnamese matches with or without marks. */

const FOLD_SKIP = /[\u0300-\u036f]/g;

export function fold(input: string): string {
  return input
    .normalize("NFD")
    .replace(FOLD_SKIP, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function collapse(input: string): string {
  return input.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** A transcript speaker label such as "BORMAN:" or "HARWOOD:" at the start of a quote: capitals only, then a colon. */
const SPEAKER_LABEL = /^\p{Lu}[\p{Lu}.'’\- ]{1,40}:\s+/u;

/**
 * The words of a source quote as a listener should see and hear them. Transcripts are hard-wrapped and carry speaker
 * labels; neither is part of what the person said. Words and punctuation are untouched.
 */
/** Characters of a leading speaker label ("BORMAN: ") in raw source text, or 0 when there is none or nothing would remain. */
export function speakerLabelLength(raw: string): number {
  const match = SPEAKER_LABEL.exec(raw);
  return match && raw.length > match[0].length ? match[0].length : 0;
}

export function displayQuote(input: string): string {
  const collapsed = collapse(input);
  const stripped = collapsed.replace(SPEAKER_LABEL, "");
  return stripped.length > 0 ? stripped : collapsed;
}

export function words(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/);
}

/** Longest match wins so "nothing" is one negator, not "no" plus a tail. */
const NEGATOR_SOURCES = [
  "did not",
  "do not",
  "does not",
  "was not",
  "were not",
  "is not",
  "are not",
  "cannot",
  "didn't",
  "don't",
  "doesn't",
  "wasn't",
  "weren't",
  "isn't",
  "aren't",
  "can't",
  "won't",
  "wouldn't",
  "shouldn't",
  "couldn't",
  "hasn't",
  "haven't",
  "hadn't",
  "never",
  "neither",
  "nobody",
  "nothing",
  "nowhere",
  "no one",
  "not",
  "khong phai",
  "khong",
].sort((a, b) => b.length - a.length);

/**
 * Diacritic-aware Vietnamese negators. They match the raw text before folding, because the unmarked forms
 * collide with ordinary words: "cha" is father, "chua" is sour ("canh chua"). "chưa", "chả" and "chẳng" carry marks.
 */
const RAW_NEGATOR = /(?<![\p{L}])(?:chưa\s+từng|chưa|chả|chẳng)(?![\p{L}])/giu;

/** Folded text with raw-only negators rewritten as "not". */
function canonical(input: string): string {
  return fold(collapse(input).replace(RAW_NEGATOR, " not "));
}

const NEGATOR_RES = NEGATOR_SOURCES.map((source) => new RegExp(`\\b${source.replace(/ /g, "\\s+")}\\b`, "g"));

const BARE_NO = /\bno\b(?!\s*\d)/g;

export function negatorCount(input: string): number {
  const text = canonical(input);
  let count = 0;
  const mask = new Array<boolean>(text.length).fill(false);
  const mark = (start: number, end: number): boolean => {
    for (let i = start; i < end; i++) if (mask[i]) return false;
    for (let i = start; i < end; i++) mask[i] = true;
    return true;
  };
  for (const re of NEGATOR_RES) {
    re.lastIndex = 0;
    for (const match of text.matchAll(re)) {
      const start = match.index ?? 0;
      if (mark(start, start + match[0].length)) count += 1;
    }
  }
  BARE_NO.lastIndex = 0;
  for (const match of text.matchAll(BARE_NO)) {
    const start = match.index ?? 0;
    if (mark(start, start + match[0].length)) count += 1;
  }
  return count;
}

export function isNegative(input: string): boolean {
  return negatorCount(input) % 2 === 1;
}

/** Yes/no particles (có … không, đã … chưa) are not a negated claim. */
export function queryIsNegated(input: string): boolean {
  const text = canonical(input)
    .replace(/[?？!！.。]+/g, " ")
    .replace(/\b(co|phai|duoc|da)\b(.{0,80}?)\b(khong|not)\b/g, "$1$2")
    .replace(/\byes or no\b/g, "")
    .replace(/\bor not\b/g, "");
  return isNegative(text);
}

const MONTHS = [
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
];

export function numbersIn(input: string): string[] {
  return input.match(/\d+/g) ?? [];
}

export function monthWords(input: string): string[] {
  const text = fold(input);
  return MONTHS.filter((month) => new RegExp(`\\b${month}\\b`).test(text));
}

const NAME_SKIP = new Set([
  "i",
  "i'm",
  "i’ve",
  "i've",
  "i'll",
  "i’d",
  "i'd",
  "my",
  "the",
  "a",
  "an",
  "what",
  "when",
  "where",
  "who",
  "did",
  "does",
  "do",
  "on",
  "in",
  "at",
  "of",
  "for",
  "and",
  "but",
  "dear",
  "this",
  "that",
  "it",
  "we",
  "our",
  "your",
  "from",
  "to",
  "if",
  "how",
  "why",
  "which",
  "was",
  "were",
  "is",
  "are",
  "can",
  "could",
  "would",
  "should",
  "please",
  "show",
  "tell",
  "give",
  "she",
  "he",
  "her",
  "his",
  "they",
  "their",
]);

/** Capitalised words that are not the first word of a sentence and not pronouns. */
export function properNames(input: string): string[] {
  const names: string[] = [];
  const sentences = input.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    const tokens = sentence.match(/[\p{L}][\p{L}'’.-]*/gu) ?? [];
    for (let i = 1; i < tokens.length; i++) {
      const token = (tokens[i] ?? "").replace(/\.+$/u, "");
      if (!/^\p{Lu}/u.test(token)) continue;
      if (NAME_SKIP.has(fold(token))) continue;
      if (token.length < 2) continue;
      names.push(token);
    }
  }
  return names;
}

const FEELING_PHRASES = [
  "proud",
  "forgive",
  "forgiven",
  "forgiveness",
  "love you",
  "i love",
  "still love",
  "miss you",
  "i miss",
  "i'm sorry",
  "i am sorry",
  "watch over",
  "always with you",
  "bless you",
  "tha thu",
  "tu hao",
  "yeu con",
  "thuong con",
  "luon ben",
  "xin loi",
  "nho con",
  "yeu em",
];

export function feelingPhrases(input: string): string[] {
  const text = fold(input);
  return FEELING_PHRASES.filter((phrase) => text.includes(phrase));
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
