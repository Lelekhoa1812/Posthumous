const MAX_CHARS = 220;

/** Abbreviations whose trailing period is not a sentence end. Compared in lower case. */
const ABBREVIATIONS = new Set([
  "dr",
  "mr",
  "mrs",
  "ms",
  "prof",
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
  "tp",
  "hcm",
  "tt",
  "tx",
]);

function isLetter(char: string): boolean {
  return /\p{L}/u.test(char);
}

function isDigit(char: string): boolean {
  return /\p{N}/u.test(char);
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
  return ABBREVIATIONS.has(token.toLowerCase());
}

function periodInsideNumber(chars: readonly string[], index: number): boolean {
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

function splitOnBoundaries(text: string): string[] {
  const chars = Array.from(text);
  const sentences: string[] = [];
  let start = 0;

  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index] ?? "";

    if (char === "." && chars[index + 1] === ".") {
      let end = index;
      while (chars[end] === ".") end += 1;
      if (continuesAfterEllipsis(chars, end)) {
        index = end - 1;
        continue;
      }
      const sentence = chars.slice(start, end).join("").trim();
      if (sentence) sentences.push(sentence);
      start = skipSpace(chars, end);
      index = start - 1;
      continue;
    }

    if (char === "…") {
      if (continuesAfterEllipsis(chars, index + 1)) continue;
      const sentence = chars.slice(start, index + 1).join("").trim();
      if (sentence) sentences.push(sentence);
      start = skipSpace(chars, index + 1);
      index = start - 1;
      continue;
    }

    const isStop = char === "." || char === "!" || char === "?" || char === "。" || char === "！" || char === "？";
    if (!isStop) continue;
    if (char === "." && (periodInsideNumber(chars, index) || abbreviationBefore(chars, index))) continue;

    const sentence = chars.slice(start, index + 1).join("").trim();
    if (sentence) sentences.push(sentence);
    start = skipSpace(chars, index + 1);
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

/** How a chunk ends. `sentence` is a sentence end, `clause` a comma, colon or dash, `split` a forced cut inside a sentence. */
export type SpeechBoundary = "sentence" | "clause" | "split";

export interface SpeechChunk {
  text: string;
  /** The boundary after this chunk. Null for the last chunk. */
  after: SpeechBoundary | null;
}

const CLAUSE_MARKS = new Set([",", ";", ":", "—", "–", "，", "；", "：", "、"]);
/** A clause cut is taken only when the piece it makes is at least this share of the limit, so no fragment is tiny. */
const MIN_CLAUSE_SHARE = 1 / 3;

function packSentence(sentence: string, maxChars: number): SpeechChunk[] {
  const chars = Array.from(sentence);
  if (chars.length <= maxChars) return [{ text: sentence, after: "sentence" }];
  const chunks: SpeechChunk[] = [];
  let offset = 0;
  while (chars.length - offset > maxChars) {
    const limit = offset + maxChars;
    let cut = -1;
    let after: SpeechBoundary = "split";
    for (let index = limit - 1; index > offset; index -= 1) {
      const char = chars[index] ?? "";
      if (CLAUSE_MARKS.has(char) && !numberChar(chars, index) && index + 1 - offset >= maxChars * MIN_CLAUSE_SHARE) {
        cut = index + 1;
        after = "clause";
        break;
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
    const piece = chars.slice(offset, cut).join("").trim();
    if (piece) chunks.push({ text: piece, after });
    offset = cut;
    while (offset < chars.length && /\s/u.test(chars[offset] ?? "")) offset += 1;
  }
  const tail = chars.slice(offset).join("").trim();
  if (tail) chunks.push({ text: tail, after: "sentence" });
  return chunks;
}

/**
 * Splits speech text on English and Vietnamese sentence ends, with the boundary kind after each chunk.
 * A period inside a number or an abbreviation stays in the chunk. An ellipsis is one mark.
 * A long sentence is cut first at a clause mark (comma, colon, dash), and only then at a space. A cut never splits a number.
 */
export function splitSpeechChunks(text: string, maxChars = MAX_CHARS): SpeechChunk[] {
  const clean = normalizeSpeechText(text);
  if (!clean) return [];
  const limit = Math.max(40, Math.min(500, Math.floor(maxChars)));
  const chunks = splitOnBoundaries(clean).flatMap((sentence) => packSentence(sentence, limit));
  if (chunks.length > 0) chunks[chunks.length - 1] = { text: chunks[chunks.length - 1]!.text, after: null };
  return chunks;
}

/** Text of each chunk from `splitSpeechChunks`. */
export function splitSpeechSentences(text: string, maxChars = MAX_CHARS): string[] {
  return splitSpeechChunks(text, maxChars).map((chunk) => chunk.text);
}
