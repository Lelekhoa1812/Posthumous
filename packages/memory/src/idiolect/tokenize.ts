import { EN_MONTHS, EN_STOP, VI_FUNCTION_HINTS, VI_STOP } from "./constants";

const STRIP_RE = /[^\p{L}\p{N}\s]/gu;

export function tokenize(text: string, lang: "en" | "vi" | "mixed"): string[] {
  const lower = lang === "en" ? text.toLocaleLowerCase("en") : text.toLocaleLowerCase("vi-VN");
  const cleaned = lower.normalize("NFC").replace(STRIP_RE, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/).filter((t) => t.length > 0);
}

export function splitSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?…])\s+|(?<=[.!?…])\n+/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : [text.trim()].filter(Boolean);
}

export function hasDigit(token: string): boolean {
  return /\d/.test(token);
}

export function hasProperNameInNgram(ngram: string, originalText: string): boolean {
  const idx = originalText.toLocaleLowerCase("vi-VN").indexOf(ngram);
  if (idx < 0) return /[A-ZÀ-Ỹ]/.test(ngram);
  const slice = originalText.slice(idx, idx + ngram.length);
  const words = slice.split(/\s+/);
  for (const w of words) {
    if (/^\p{Lu}/u.test(w) && w.length > 1) return true;
  }
  return false;
}

export function ngramHasMonth(ngram: string): boolean {
  const lower = ngram.toLocaleLowerCase("en");
  return EN_MONTHS.some((m) => lower.includes(m));
}

export function ngramHasLeakage(ngram: string, originalTexts: string[]): boolean {
  if (/\d/.test(ngram)) return true;
  if (ngramHasMonth(ngram)) return true;
  for (const text of originalTexts) {
    if (hasProperNameInNgram(ngram, text)) return true;
  }
  return false;
}

export function isStopwordOnly(tokens: string[]): boolean {
  return tokens.every((t) => EN_STOP.has(t) || VI_STOP.has(t));
}

export function guessTokenLanguage(token: string): "en" | "vi" {
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/iu.test(token)) {
    return "vi";
  }
  if (VI_FUNCTION_HINTS.has(token)) return "vi";
  if (/^[a-z]+$/i.test(token)) return "en";
  return "vi";
}

export function isEnContraction(token: string): boolean {
  return /^[a-z]+('ll|'re|'ve|'m|'d|'s|n't)$/i.test(token);
}

export function isFillerLikeEn(token: string, prev: string | undefined, next: string | undefined): boolean {
  if (token !== "like") return token === "well" || token === "um" || token === "uh";
  if (!prev && !next) return true;
  const nextLower = next?.toLocaleLowerCase("en");
  if (!nextLower) return true;
  const contentAfterLike = new Set([
    "a",
    "an",
    "the",
    "this",
    "that",
    "my",
    "your",
    "his",
    "her",
    "our",
    "their",
    "one",
    "two",
    "three",
  ]);
  return !contentAfterLike.has(nextLower);
}

export function multiWordMatch(tokens: string[], i: number, phrase: string): boolean {
  const parts = phrase.split(/\s+/);
  if (i + parts.length > tokens.length) return false;
  for (let j = 0; j < parts.length; j += 1) {
    if (tokens[i + j] !== parts[j]) return false;
  }
  return true;
}