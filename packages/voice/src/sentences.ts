const MAX_CHARS = 220;

/** Word count above which a single sentence is split into verbatim breath groups. */
export const BREATH_GROUP_MAX_WORDS = 24;
/** Character count above which a single sentence is split into verbatim breath groups. */
export const BREATH_GROUP_MAX_CHARS = 160;

/** Silence after a sentence end. A breath is a few hundred milliseconds. */
export const SENTENCE_GAP_MS = 300;
/** Silence after an intra-sentence clause boundary (dash, semicolon, colon, comma). */
export const CLAUSE_GAP_MS = 120;

/** Quoted fragments shorter than this word count are kept intact and never broken internally. */
const SHORT_QUOTE_MAX_WORDS = 5;

/** Abbreviations whose trailing period is not a sentence end. Compared in lower case. */
const ABBREVIATIONS = new Set([
  "dr",
  "mr",
  "mrs",
  "ms",
  "prof",
  "capt",
  "col",
  "gen",
  "lt",
  "sgt",
  "rev",
  "mt",
  "sr",
  "jr",
  "st",
  "vs",
  "etc",
  "no",
  "fig",
  "vol",
  "inc",
  "ltd",
  "co",
  "jan",
  "feb",
  "aug",
  "sep",
  "sept",
  "oct",
  "nov",
  "dec",
  "tp",
  "hcm",
  "tt",
  "tx",
  "ths",
  "ts",
  "pgs",
  "gs",
]);

/** Diacritic-folded English and Vietnamese conjunctions that commonly open a breath-group clause after a comma. */
const CLAUSE_CONJUNCTIONS = new Set([
  "and",
  "but",
  "so",
  "or",
  "yet",
  "nor",
  "because",
  "which",
  "while",
  "although",
  "though",
  "since",
  "where",
  "when",
  "until",
  "unless",
  "however",
  "then",
  "before",
  "after",
  "whereas",
  "otherwise",
  "therefore",
  "still",
  "va",
  "nhung",
  "nen",
  "vi",
  "ma",
  "roi",
  "con",
  "thi",
  "hay",
  "hoac",
  "neu",
  "khi",
  "tuy",
  "du",
  "de",
  "boi",
]);

const FOLD_DIACRITICS = /[\u0300-\u036f]/g;
const CLOSING_ATTACHED = new Set(["\"", "”", "’", "»", ")", "]"]);
const STRONG_CLAUSE_MARKS = new Set([";", ":", "—", "–", "；", "："]);
const COMMA_CLAUSE_MARKS = new Set([",", "，", "、"]);

function foldWord(word: string): string {
  return word
    .normalize("NFD")
    .replace(FOLD_DIACRITICS, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

function isLetter(char: string): boolean {
  return /\p{L}/u.test(char);
}

function isDigit(char: string): boolean {
  return /\p{N}/u.test(char);
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

/** NFC, one space between tokens. Numbers and abbreviations stay intact. */
export function normalizeSpeechText(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

function abbreviationBefore(chars: readonly string[], periodIndex: number): boolean {
  let start = periodIndex;
  while (start > 0 && isLetter(chars[start - 1] ?? "")) start -= 1;
  const token = chars.slice(start, periodIndex).join("");
  if (!token) return false;
  if (Array.from(token).length === 1) return true;
  return ABBREVIATIONS.has(foldWord(token));
}

function periodInsideNumber(chars: readonly string[], index: number): boolean {
  return isDigit(chars[index - 1] ?? "") && isDigit(chars[index + 1] ?? "");
}

function commaInsideNumber(chars: readonly string[], index: number): boolean {
  return isDigit(chars[index - 1] ?? "") && isDigit(chars[index + 1] ?? "");
}

function markBetweenDigits(chars: readonly string[], index: number): boolean {
  return isDigit(chars[index - 1] ?? "") && isDigit(chars[index + 1] ?? "");
}

function continuesAfterEllipsis(chars: readonly string[], after: number): boolean {
  let index = after;
  while (index < chars.length && /\s/u.test(chars[index] ?? "")) index += 1;
  const next = chars[index] ?? "";
  return /\p{Ll}/u.test(next);
}

function skipSpace(chars: readonly string[], index: number): number {
  let next = index;
  while (next < chars.length && /\s/u.test(chars[next] ?? "")) next += 1;
  return next;
}

interface QuoteSpan {
  open: number;
  close: number;
  words: number;
}

/** Finds matched double, curly and guillemet quote spans so short quoted fragments are never broken internally. */
function findQuoteSpans(chars: readonly string[]): QuoteSpan[] {
  const spans: QuoteSpan[] = [];
  const openStack: { char: string; expectedClose: string; index: number }[] = [];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] ?? "";
    const top = openStack[openStack.length - 1];

    if (top && ch === top.expectedClose) {
      // Avoid mistaking a word-internal apostrophe (e.g. don’t) for a closing single quote.
      if (ch === "’" && isLetter(chars[i - 1] ?? "") && isLetter(chars[i + 1] ?? "")) continue;
      openStack.pop();
      const inner = chars.slice(top.index + 1, i).join("").trim();
      spans.push({ open: top.index, close: i, words: wordCount(inner) });
      continue;
    }

    if (ch === "\"") {
      openStack.push({ char: ch, expectedClose: "\"", index: i });
    } else if (ch === "“") {
      openStack.push({ char: ch, expectedClose: "”", index: i });
    } else if (ch === "«") {
      openStack.push({ char: ch, expectedClose: "»", index: i });
    } else if (ch === "‘") {
      const prev = chars[i - 1] ?? "";
      if (i === 0 || /\s|\(|\[/u.test(prev)) {
        openStack.push({ char: ch, expectedClose: "’", index: i });
      }
    }
  }

  return spans;
}

function isContinuationAfterQuote(chars: readonly string[], afterClose: number): boolean {
  const nextIdx = skipSpace(chars, afterClose);
  const next = chars[nextIdx] ?? "";
  if (!next) return false;
  return /\p{Ll}/u.test(next) || COMMA_CLAUSE_MARKS.has(next) || STRONG_CLAUSE_MARKS.has(next);
}

function splitOnBoundaries(text: string): string[] {
  const chars = Array.from(text);
  const quoteSpans = findQuoteSpans(chars);
  const shortQuotes = quoteSpans.filter((q) => q.words < SHORT_QUOTE_MAX_WORDS);
  const sentences: string[] = [];
  let start = 0;

  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index] ?? "";

    let stopEnd = -1;

    if (char === "." && chars[index + 1] === ".") {
      let end = index;
      while (chars[end] === ".") end += 1;
      if (continuesAfterEllipsis(chars, end)) {
        index = end - 1;
        continue;
      }
      stopEnd = end;
    } else if (char === "…") {
      if (continuesAfterEllipsis(chars, index + 1)) continue;
      stopEnd = index + 1;
    } else {
      const isStop = char === "." || char === "!" || char === "?" || char === "。" || char === "！" || char === "？";
      if (!isStop) continue;
      if (char === "." && (periodInsideNumber(chars, index) || abbreviationBefore(chars, index))) continue;
      let end = index + 1;
      // Keep consecutive exclamation/question marks together (e.g. "Really?!").
      if (char === "!" || char === "?") {
        while (chars[end] === "!" || chars[end] === "?") end += 1;
      }
      stopEnd = end;
    }

    // Never split inside a short quoted fragment (< 5 words); only break after its closing quote if a new sentence follows.
    const enclosingShort = shortQuotes.find((q) => q.open < index && index < q.close);
    if (enclosingShort) {
      if (stopEnd < enclosingShort.close) {
        index = stopEnd - 1;
        continue;
      }
      if (isContinuationAfterQuote(chars, enclosingShort.close + 1)) {
        index = enclosingShort.close;
        continue;
      }
      stopEnd = enclosingShort.close + 1;
    } else {
      // Keep an immediately trailing closing quote or bracket with the sentence it closes.
      while (stopEnd < chars.length && CLOSING_ATTACHED.has(chars[stopEnd] ?? "")) {
        const closingSpan = quoteSpans.find((q) => q.close === stopEnd && q.open >= start);
        if (closingSpan) {
          stopEnd += 1;
          continue;
        }
        const ch = chars[stopEnd];
        if (ch === ")" || ch === "]") {
          stopEnd += 1;
          continue;
        }
        break;
      }
    }

    const sentence = chars.slice(start, stopEnd).join("").trim();
    if (sentence) sentences.push(sentence);
    start = skipSpace(chars, stopEnd);
    index = start - 1;
  }

  const tail = chars.slice(start).join("").trim();
  if (tail) sentences.push(tail);
  return sentences;
}

function numberChar(chars: readonly string[], index: number): boolean {
  const char = chars[index] ?? "";
  if (isDigit(char)) return true;
  if (char !== "," && char !== ".") return false;
  return isDigit(chars[index - 1] ?? "") || isDigit(chars[index + 1] ?? "");
}

/** True when a comma immediately follows "e.g." or "i.e." so we never strand the latin abbreviation at chunk end. */
function isIntroAbbrevComma(chars: readonly string[], commaIndex: number): boolean {
  const prefix = chars.slice(Math.max(0, commaIndex - 5), commaIndex).join("").toLowerCase();
  return /(?:^|[\s(\["“])(?:e\.g\.|i\.e\.)$/u.test(prefix);
}

/** True when a comma separates a day number from a 4-digit year (e.g. "July 4, 1976"). */
function isDateYearComma(chars: readonly string[], commaIndex: number): boolean {
  const before = chars.slice(Math.max(0, commaIndex - 4), commaIndex).join("");
  if (!/(?:^|\s)\d{1,2}$/.test(before)) return false;
  const after = chars.slice(commaIndex + 1, Math.min(chars.length, commaIndex + 7)).join("");
  return /^\s+(?:1\d{3}|2\d{3})(?:\b|[^\p{N}])/u.test(after);
}

/** True when cutting at a whitespace index would split an abbreviation or initial from the word it modifies. */
function endsWithAbbreviation(chars: readonly string[], cutIndex: number): boolean {
  let end = cutIndex;
  while (end > 0 && /\s/u.test(chars[end - 1] ?? "")) end -= 1;
  if (end === 0 || chars[end - 1] !== ".") return false;
  return abbreviationBefore(chars, end - 1);
}

/** How a chunk ends. `sentence` is a sentence end, `clause` a comma, colon, semicolon or dash, `split` a forced cut inside a sentence. */
export type SpeechBoundary = "sentence" | "clause" | "split";

export interface SpeechChunk {
  text: string;
  /** The boundary after this chunk. Null for the last chunk. */
  after: SpeechBoundary | null;
  /** Natural pause duration in milliseconds after this chunk (0 for the last chunk or forced splits). */
  gapAfterMs: number;
}

function pauseMsFor(after: SpeechBoundary | null): number {
  if (after === "sentence") return SENTENCE_GAP_MS;
  if (after === "clause") return CLAUSE_GAP_MS;
  return 0;
}

const CLAUSE_MARKS = new Set([",", ";", ":", "—", "–", "，", "；", "：", "、"]);
/** A clause cut is taken only when the piece it makes is at least this share of the limit, so no fragment is tiny. */
const MIN_CLAUSE_SHARE = 1 / 3;

/**
 * Recursively splits a long sentence into verbatim breath groups at natural spoken clause boundaries
 * (`—`, `–`, `;`, `:`, or `,` before conjunctions / mid-sentence) without altering, adding or deleting a single word.
 */
function splitBreathGroups(
  piece: string,
  maxWords: number,
  maxChars: number,
  hardMaxChars: number,
): string[] {
  const chars = Array.from(piece);
  const totalWords = wordCount(piece);
  if (totalWords <= maxWords && chars.length <= maxChars) return [piece];

  const quoteSpans = findQuoteSpans(chars);
  const shortQuotes = quoteSpans.filter((q) => q.words < SHORT_QUOTE_MAX_WORDS);
  const insideShortQuote = (cutIdx: number) => shortQuotes.some((q) => q.open < cutIdx && cutIdx <= q.close);

  const minSideWords = totalWords >= 12 ? 4 : 2;
  const midChars = chars.length / 2;

  let bestCut = -1;
  let bestScore = -Infinity;

  for (let index = 0; index < chars.length; index += 1) {
    const ch = chars[index] ?? "";
    let tier = 0;

    if (STRONG_CLAUSE_MARKS.has(ch)) {
      if ((ch === ":" || ch === "：" || ch === "—" || ch === "–") && markBetweenDigits(chars, index)) continue;
      // For repeated dashes, stay at the end of the dash run.
      if ((ch === "—" || ch === "–") && (chars[index + 1] === "—" || chars[index + 1] === "–")) continue;
      tier = 4;
    } else if (COMMA_CLAUSE_MARKS.has(ch)) {
      if (commaInsideNumber(chars, index) || isIntroAbbrevComma(chars, index) || isDateYearComma(chars, index)) {
        continue;
      }
      tier = 2;
    } else {
      continue;
    }

    let cut = index + 1;
    // Keep any immediately attached closing quote or bracket with the preceding clause.
    while (cut < chars.length && CLOSING_ATTACHED.has(chars[cut] ?? "")) {
      const closingSpan = quoteSpans.find((q) => q.close === cut);
      if (closingSpan || chars[cut] === ")" || chars[cut] === "]") {
        cut += 1;
        continue;
      }
      break;
    }

    if (insideShortQuote(cut)) continue;

    const leftText = chars.slice(0, cut).join("").trim();
    const rightText = chars.slice(cut).join("").trim();
    if (!leftText || !rightText) continue;

    const leftWords = wordCount(leftText);
    const rightWords = wordCount(rightText);
    if (leftWords < minSideWords || rightWords < minSideWords) continue;

    if (tier === 2) {
      const nextToken = rightText.split(/\s+/u)[0] ?? "";
      const nextWord = foldWord(nextToken.replace(/^["“'‘(\[«]+/u, "").replace(/[^\p{L}]+$/u, ""));
      if (CLAUSE_CONJUNCTIONS.has(nextWord)) {
        tier = 3;
      }
    }

    const leftChars = Array.from(leftText).length;
    const rightChars = Array.from(rightText).length;
    const balance = 1 - Math.abs(cut - midChars) / midChars;
    const fitsBoth =
      leftWords <= maxWords && leftChars <= maxChars && rightWords <= maxWords && rightChars <= maxChars ? 2.0 : 0;
    const fitsHard = leftChars <= hardMaxChars || rightChars <= hardMaxChars ? 0.5 : 0;
    const score = tier * 0.6 + balance * 1.5 + fitsBoth + fitsHard;

    if (score > bestScore) {
      bestScore = score;
      bestCut = cut;
    }
  }

  if (bestCut < 0) return [piece];

  const left = chars.slice(0, bestCut).join("").trim();
  const right = chars.slice(bestCut).join("").trim();
  if (!left || !right || left.length >= piece.length || right.length >= piece.length) return [piece];

  return [
    ...splitBreathGroups(left, maxWords, maxChars, hardMaxChars),
    ...splitBreathGroups(right, maxWords, maxChars, hardMaxChars),
  ];
}

function packPiece(piece: string, maxChars: number, endBoundary: SpeechBoundary): SpeechChunk[] {
  const chars = Array.from(piece);
  if (chars.length <= maxChars) {
    return [{ text: piece, after: endBoundary, gapAfterMs: pauseMsFor(endBoundary) }];
  }

  const shortQuotes = findQuoteSpans(chars).filter((q) => q.words < SHORT_QUOTE_MAX_WORDS);
  const insideShortQuote = (cutIdx: number) => shortQuotes.some((q) => q.open < cutIdx && cutIdx <= q.close);

  const chunks: SpeechChunk[] = [];
  let offset = 0;
  while (chars.length - offset > maxChars) {
    const limit = offset + maxChars;
    let cut = -1;
    let after: SpeechBoundary = "split";
    for (let index = limit - 1; index > offset; index -= 1) {
      const char = chars[index] ?? "";
      if (
        CLAUSE_MARKS.has(char) &&
        !commaInsideNumber(chars, index) &&
        !(char === ":" && markBetweenDigits(chars, index)) &&
        !((char === "—" || char === "–") && markBetweenDigits(chars, index)) &&
        !isIntroAbbrevComma(chars, index) &&
        !isDateYearComma(chars, index) &&
        !insideShortQuote(index + 1) &&
        index + 1 - offset >= maxChars * MIN_CLAUSE_SHARE
      ) {
        cut = index + 1;
        after = "clause";
        break;
      }
    }
    if (cut < 0) {
      // First pass: prefer a space outside short quotes and not right after an abbreviation or initial.
      for (let index = limit - 1; index > offset; index -= 1) {
        if (/\s/u.test(chars[index] ?? "") && !insideShortQuote(index) && !endsWithAbbreviation(chars, index)) {
          cut = index;
          break;
        }
      }
    }
    if (cut < 0) {
      for (let index = limit - 1; index > offset; index -= 1) {
        if (/\s/u.test(chars[index] ?? "")) {
          cut = index;
          break;
        }
      }
    }
    if (cut < 0) {
      cut = limit;
      if (numberChar(chars, cut) || numberChar(chars, cut - 1)) {
        while (cut < chars.length && numberChar(chars, cut)) cut += 1;
      }
    }
    const text = chars.slice(offset, cut).join("").trim();
    if (text) chunks.push({ text, after, gapAfterMs: pauseMsFor(after) });
    offset = cut;
    while (offset < chars.length && /\s/u.test(chars[offset] ?? "")) offset += 1;
  }
  const tail = chars.slice(offset).join("").trim();
  if (tail) chunks.push({ text: tail, after: endBoundary, gapAfterMs: pauseMsFor(endBoundary) });
  return chunks;
}

function packSentence(sentence: string, maxChars: number): SpeechChunk[] {
  const breathMaxChars = Math.min(BREATH_GROUP_MAX_CHARS, maxChars);
  const groups = splitBreathGroups(sentence, BREATH_GROUP_MAX_WORDS, breathMaxChars, maxChars);
  const chunks: SpeechChunk[] = [];
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i]!;
    const endBoundary: SpeechBoundary = i < groups.length - 1 ? "clause" : "sentence";
    chunks.push(...packPiece(group, maxChars, endBoundary));
  }
  return chunks;
}

/**
 * Splits speech text on English and Vietnamese sentence ends and splits long sentences (> 24 words or > 160 chars)
 * into verbatim breath groups at natural clause marks (`—`, `;`, `:`, `,`), carrying the boundary kind and natural
 * pause duration (`gapAfterMs`) after each chunk.
 *
 * Abbreviations, initials, decimals, years and short quoted fragments (< 5 words) are kept intact.
 * Every word and punctuation mark is preserved verbatim.
 */
export function splitSpeechChunks(text: string, maxChars = MAX_CHARS): SpeechChunk[] {
  const clean = normalizeSpeechText(text);
  if (!clean) return [];
  const limit = Math.max(40, Math.min(500, Math.floor(maxChars)));
  const chunks = splitOnBoundaries(clean).flatMap((sentence) => packSentence(sentence, limit));
  if (chunks.length > 0) {
    const last = chunks[chunks.length - 1]!;
    chunks[chunks.length - 1] = { text: last.text, after: null, gapAfterMs: 0 };
  }
  return chunks;
}

/** Text of each chunk from `splitSpeechChunks`. */
export function splitSpeechSentences(text: string, maxChars = MAX_CHARS): string[] {
  return splitSpeechChunks(text, maxChars).map((chunk) => chunk.text);
}
