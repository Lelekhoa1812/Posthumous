import type { Locale, RetrievalQuery } from "./types";
import { collapse, fold, queryIsNegated } from "./text";

const EN_FUNCTION = new Set([
  "the", "a", "an", "did", "does", "was", "were", "what", "when", "where", "who", "how",
  "she", "her", "his", "is", "are", "of", "to", "in", "on", "and", "for", "with", "from",
]);

const VI_FUNCTION = new Set([
  "khong", "nhung", "duoc", "minh", "cua", "toi", "nao", "voi", "nhu", "cung", "nhieu",
  "hay", "lam", "cac", "nay", "neu", "roi", "nhe", "chua", "chang", "trong", "em", "anh", "chi",
]);

const NAME_LEAD = new Set(["the", "a", "an", "dear", "what", "when", "where", "who", "did", "on", "in", "my"]);

const MONTH_INDEX: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

type Span = { from: string; to: string };

function tokens(text: string): string[] {
  return text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? [];
}

function detectLanguage(raw: string): Locale | "mixed" {
  const hasMarks = /[ăâêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵđ]/i.test(raw);
  const folded = tokens(fold(raw));
  const en = folded.filter((token) => EN_FUNCTION.has(token)).length;
  const vi = folded.filter((token) => VI_FUNCTION.has(token)).length;
  const viSignal = hasMarks || vi >= 2;
  const enSignal = en >= 2;
  if (viSignal && enSignal) return "mixed";
  if (viSignal) return "vi";
  return "en";
}

function entities(raw: string): string[] {
  const found = raw.match(/(?:\p{Lu}[\p{L}'’.-]*)(?:\s+\p{Lu}[\p{L}'’.-]*)*/gu) ?? [];
  const names: string[] = [];
  for (const sequence of found) {
    const parts = sequence.split(/\s+/).filter((part) => !NAME_LEAD.has(fold(part)));
    if (parts.length === 0) continue;
    if (parts.length === 1 && parts[0]!.length < 2) continue;
    names.push(parts.join(" "));
  }
  return [...new Set(names)].slice(0, 12);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function monthEnd(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(last)}`;
}

function yearSpan(year: number): Span {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

function decadeSpan(decade: number): Span | null {
  if (decade < 0 || decade > 90 || decade % 10 !== 0) return null;
  const base = decade >= 30 ? 1900 + decade : 2000 + decade;
  return { from: `${base}-01-01`, to: `${base + 9}-12-31` };
}

function timeSpans(raw: string): Span[] {
  const text = fold(raw);
  const spans: Span[] = [];
  const preciseYears = new Set<number>();
  for (const match of text.matchAll(/\b(?:in the\s+)?(\d0)s\b/g)) {
    const span = decadeSpan(Number(match[1]));
    if (span) spans.push(span);
  }
  for (const match of text.matchAll(/\bthap nien\s+(\d0)\b/g)) {
    const span = decadeSpan(Number(match[1]));
    if (span) spans.push(span);
  }
  for (const match of text.matchAll(/\bthang\s+(\d{1,2})\s+nam\s+((?:19|20)\d{2})\b/g)) {
    const month = Number(match[1]);
    const year = Number(match[2]);
    if (month >= 1 && month <= 12) {
      preciseYears.add(year);
      spans.push({ from: `${year}-${pad(month)}-01`, to: monthEnd(year, month) });
    }
  }
  for (const [name, month] of Object.entries(MONTH_INDEX)) {
    const re = new RegExp(`\\b(?:(\\d{1,2})\\s+)?${name}\\s+((?:19|20)\\d{2})\\b`, "g");
    for (const match of text.matchAll(re)) {
      const year = Number(match[2]);
      preciseYears.add(year);
      spans.push({ from: `${year}-${pad(month)}-01`, to: monthEnd(year, month) });
    }
  }
  for (const match of text.matchAll(/\b((?:19|20)\d{2})\b/g)) {
    const year = Number(match[1]);
    if (year >= 1900 && year <= 2099 && !preciseYears.has(year)) spans.push(yearSpan(year));
  }
  return spans;
}

function termsOf(raw: string, language: Locale | "mixed"): string[] {
  const stop = language === "vi" ? VI_FUNCTION : EN_FUNCTION;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens(raw.normalize("NFC"))) {
    const key = token.toLocaleLowerCase("en");
    if (key.length < 2) continue;
    if (stop.has(fold(key)) || EN_FUNCTION.has(fold(key)) || VI_FUNCTION.has(fold(key))) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= 24) break;
  }
  return out;
}

export function extractQuery(raw: string): RetrievalQuery {
  const normalized = collapse(raw);
  const language = detectLanguage(raw);
  const spans = timeSpans(raw);
  let timeFrom: string | null = null;
  let timeTo: string | null = null;
  for (const span of spans) {
    if (!timeFrom || span.from < timeFrom) timeFrom = span.from;
    if (!timeTo || span.to > timeTo) timeTo = span.to;
  }
  return {
    raw,
    normalized,
    language,
    terms: termsOf(raw, language),
    entities: entities(raw),
    timeFrom,
    timeTo,
    negated: queryIsNegated(raw),
  };
}
