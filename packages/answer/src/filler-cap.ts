/**
 * Filler cap (ST-3, pressure suite decision 9). The style step may add a listed filler, but code decides whether one
 * survives. Across the styled lines of one turn at most one filler phrase added by the style step is kept, and only
 * when a gate derived from the subject's own rate passes. Pure functions. No model calls.
 */
import type { StyleProfile } from "@posthumous/memory";
import { words } from "./text";
import type { StyledLine, VerifiedProposition } from "./types";

/** Fillers the cap watches even when the profile does not list them. Mirrors the eval candidate lists. */
const FILLER_LEXICON = ["well", "you know", "I mean", "anyway", "mind you", "à", "ừ", "nhé", "nha", "mà", "thì", "đó", "vậy", "rồi", "chứ", "hả"] as const;

const LETTER = "[\\p{L}\\p{M}]";

/** The subject's own rate for one filler: uses per 100 words in the profile sample. Zero when the profile lists none. */
export function ownFillerRate(profile: StyleProfile | null, phrase: string): number {
  if (!profile || profile.fidelity === "NONE" || profile.sampleWords <= 0) return 0;
  const key = phrase.trim().toLocaleLowerCase();
  const item = profile.fillers.find((filler) => filler.text.trim().toLocaleLowerCase() === key);
  return item ? (item.count / profile.sampleWords) * 100 : 0;
}

/** FNV-1a with a murmur3 finaliser, mapped to [0, 1). Stable across runs and platforms. */
export function stableUnit(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967296;
}

/**
 * Expected uses = rate x words / 100, capped at 1. The turn keeps one filler when its stable hash falls under that
 * expectation, so the same turn id always gives the same answer and the use rate over many turns tracks the rate.
 */
export function fillerGate(turnId: string, ratePer100Words: number, styledWords: number): boolean {
  const expected = Math.min(1, (ratePer100Words * Math.max(0, styledWords)) / 100);
  return stableUnit(`filler-cap:${turnId}`) < expected;
}

type Phrase = { phrase: string; rate: number };
type Occurrence = { start: number; end: number; rate: number };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function phrasesFor(profile: StyleProfile | null): Phrase[] {
  const seen = new Map<string, Phrase>();
  const candidates = [...(profile?.fillers.map((filler) => filler.text) ?? []), ...FILLER_LEXICON];
  for (const raw of candidates) {
    const phrase = raw.trim();
    const key = phrase.toLocaleLowerCase();
    if (phrase.length === 0 || phrase.length > 40 || /\d/.test(phrase) || seen.has(key)) continue;
    seen.set(key, { phrase, rate: ownFillerRate(profile, phrase) });
  }
  return [...seen.values()];
}

/** The quote as written, and the same quote with its first letter lowered (the vocative case). */
function quoteVariants(quote: string): string[] {
  const body = quote.trim();
  if (body.length < 2) return [];
  return [body, body.slice(0, 1).toLocaleLowerCase("vi") + body.slice(1)];
}

function containsQuote(text: string, quote: string): boolean {
  return quoteVariants(quote).some((variant) => text.includes(variant)) || text.includes(quote);
}

function verbatimSpans(text: string, quotes: readonly string[]): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const quote of quotes) {
    for (const variant of quoteVariants(quote)) {
      let from = text.indexOf(variant);
      while (from >= 0) {
        spans.push([from, from + variant.length]);
        from = text.indexOf(variant, from + 1);
      }
    }
  }
  return spans;
}

/** Filler occurrences the style step added: outside every verbatim quote or copied sentence of the evidence. */
function occurrencesIn(text: string, phrases: readonly Phrase[], quotes: readonly string[]): Occurrence[] {
  const spans = verbatimSpans(text, quotes);
  const found: Occurrence[] = [];
  for (const { phrase, rate } of phrases) {
    const pattern = new RegExp(`(?<!${LETTER})${escapeRegExp(phrase)}(?!${LETTER})(?!-)`, "giu");
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (spans.some(([from, to]) => start >= from && end <= to)) continue;
      found.push({ start, end, rate });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/**
 * Removes one filler and its adjoining comma or spacing. Returns null when the cut would not read cleanly
 * (for example "as well." leaves "as."), so the caller falls back to the template line.
 */
export function cutFiller(text: string, start: number, end: number): string | null {
  let pre = text.slice(0, start);
  let post = text.slice(end);
  const sentenceStart = pre.trim() === "" || /[.!?…]["”’']?\s+$/u.test(pre);
  const commaBefore = /,\s*$/u.test(pre);
  const commaAfter = /^\s*,/u.test(post);
  const wordAfter = /^\s+\p{L}/u.test(post);
  if (!(commaBefore || commaAfter || ((sentenceStart || /\s$/u.test(pre)) && wordAfter))) return null;
  if (commaAfter) post = post.replace(/^\s*,\s*/u, "");
  else if (/^\s*[.!?…]/u.test(post)) pre = pre.replace(/[\s,]+$/u, "");
  else pre = pre.replace(/\s+$/u, "");
  if (pre.trim() === "") post = post.replace(/^\s+/u, "");
  if (sentenceStart) post = post.replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase("en"));
  return pre + post;
}

/**
 * Enforces the cap across the styled lines of one turn. Lines that cannot lose a filler cleanly, or that would lose
 * part of a verbatim quote, go back to their template line.
 */
export function capFillers(input: {
  lines: StyledLine[];
  props: readonly VerifiedProposition[];
  templates: readonly string[];
  profile: StyleProfile | null;
  turnId: string;
}): StyledLine[] {
  const phrases = phrasesFor(input.profile);
  const quotesFor = (index: number): string[] => input.props[index]?.evidence.map((item) => item.quote) ?? [];
  const perLine = input.lines.map((line, index) => (line.styled ? occurrencesIn(line.text, phrases, quotesFor(index)) : []));
  const firstLine = perLine.findIndex((found) => found.length > 0);
  if (firstLine < 0) return input.lines;
  const first = perLine[firstLine]![0]!;
  const styledWords = words(input.lines.map((line) => line.text).join(" ")).length;
  const kept = fillerGate(input.turnId, first.rate, styledWords) ? first : null;

  return input.lines.map((line, index) => {
    const found = perLine[index] ?? [];
    const removals = found.filter((occurrence) => occurrence !== kept);
    if (removals.length === 0) return line;
    const fallback: StyledLine = { id: line.id, text: input.templates[index] ?? line.text, styled: false, driftReasons: ["filler_cap"] };
    let text: string | null = line.text;
    for (const occurrence of [...removals].sort((a, b) => b.start - a.start)) {
      text = cutFiller(text, occurrence.start, occurrence.end);
      if (text === null) return fallback;
    }
    const quotes = quotesFor(index);
    if (text.trim().length === 0 || !quotes.every((quote) => containsQuote(text!, quote))) return fallback;
    return { ...line, text };
  });
}
