import { MemoryError } from "./errors";
import type { ScribeWord, SegmentDraft, SegmentTextOptions } from "./types";

export const SEGMENT_MAX_TOKENS = 600;
/** Tighter cap for interview and transcript utterances so each exchange keeps a focused vector representation. */
export const TRANSCRIPT_MAX_TOKENS = 300;
export const SEGMENT_MIN_TOKENS = 40;

type Span = { start: number; end: number };

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  let tokens = 0;
  for (const part of trimmed.split(/\s+/u)) {
    const chars = [...part].length;
    tokens += Math.max(1, Math.ceil(chars / 4));
  }
  return tokens;
}

function isTrim(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\u2028" || ch === "\u2029";
}

function trimSpan(text: string, span: Span): Span {
  let start = span.start;
  let end = span.end;
  while (start < end && isTrim(text[start]!)) start += 1;
  while (end > start && isTrim(text[end - 1]!)) end -= 1;
  return { start, end };
}

function paragraphSpans(text: string): Span[] {
  const raw: Span[] = [];
  const re = /\r?\n[ \t]*\r?\n/g;
  let cursor = 0;
  for (const match of text.matchAll(re)) {
    const index = match.index ?? 0;
    raw.push({ start: cursor, end: index });
    cursor = index + match[0].length;
  }
  raw.push({ start: cursor, end: text.length });
  return raw.map((span) => trimSpan(text, span)).filter((span) => span.end > span.start);
}

function isAbbrev(text: string, from: number, dot: number): boolean {
  let wordStart = dot;
  while (wordStart > from && /[A-Za-z.]/u.test(text[wordStart - 1]!)) wordStart -= 1;
  const word = text.slice(wordStart, dot + 1);
  return /^(Mr|Mrs|Ms|Dr|St|Sr|Jr|vs|etc|Prof)\.$/.test(word) || /^[A-Z]\.$/.test(word);
}

function sentenceSpans(text: string, span: Span): Span[] {
  const sentences: Span[] = [];
  let start = span.start;
  for (let i = span.start; i < span.end; i++) {
    const ch = text[i]!;
    if (ch !== "." && ch !== "!" && ch !== "?" && ch !== "…") continue;
    if (ch === "." && isAbbrev(text, start, i)) continue;
    let j = i + 1;
    while (j < span.end && (text[j] === "." || text[j] === "!" || text[j] === "?")) j += 1;
    if (j < span.end && !isTrim(text[j]!)) continue;
    const piece = trimSpan(text, { start, end: j });
    if (piece.end > piece.start) sentences.push(piece);
    while (j < span.end && isTrim(text[j]!)) j += 1;
    start = j;
    i = j - 1;
  }
  if (start < span.end) {
    const last = trimSpan(text, { start, end: span.end });
    if (last.end > last.start) sentences.push(last);
  }
  return sentences.length > 0 ? sentences : [trimSpan(text, span)].filter((item) => item.end > item.start);
}

function avoidSurrogate(text: string, index: number): number {
  if (index <= 0 || index >= text.length) return index;
  const code = text.charCodeAt(index - 1);
  if (code >= 0xd800 && code <= 0xdbff) return index - 1;
  return index;
}

function hardSplit(text: string, span: Span, maxTokens: number): Span[] {
  const out: Span[] = [];
  let start = span.start;
  while (start < span.end) {
    while (start < span.end && isTrim(text[start]!)) start += 1;
    if (start >= span.end) break;
    if (estimateTokens(text.slice(start, span.end)) <= maxTokens) {
      const last = trimSpan(text, { start, end: span.end });
      if (last.end > last.start) out.push(last);
      break;
    }
    let end = start;
    let lastBreak = -1;
    const targetTokens = Math.max(1, Math.floor(maxTokens * 0.75));
    for (let i = start; i < span.end; i++) {
      if (isTrim(text[i]!)) lastBreak = i;
      if (estimateTokens(text.slice(start, i + 1)) > targetTokens && lastBreak > start) {
        end = lastBreak;
        break;
      }
    }
    if (end <= start) end = avoidSurrogate(text, Math.min(span.end, start + Math.max(1, maxTokens * 3)));
    if (end <= start) {
      const code = text.charCodeAt(start);
      end = Math.min(span.end, start + (code >= 0xd800 && code <= 0xdbff ? 2 : 1));
    }
    const piece = trimSpan(text, { start, end });
    if (piece.end > piece.start) out.push(piece);
    start = end;
  }
  return out;
}

function packSentences(text: string, sentences: Span[], maxTokens: number): Span[] {
  const out: Span[] = [];
  let current: Span | null = null;
  for (const sentence of sentences) {
    if (estimateTokens(text.slice(sentence.start, sentence.end)) > maxTokens) {
      if (current) out.push(current);
      current = null;
      out.push(...hardSplit(text, sentence, maxTokens));
      continue;
    }
    if (!current) {
      current = { ...sentence };
      continue;
    }
    if (estimateTokens(text.slice(current.start, sentence.end)) <= maxTokens) {
      current = { start: current.start, end: sentence.end };
    } else {
      out.push(current);
      current = { ...sentence };
    }
  }
  if (current) out.push(current);
  return out;
}

function sameSpeaker(a: SegmentDraft, b: SegmentDraft): boolean {
  return (a.speakerLabel ?? null) === (b.speakerLabel ?? null);
}

function mergeTiny(text: string, drafts: SegmentDraft[], minTokens: number, maxTokens: number): SegmentDraft[] {
  const out: SegmentDraft[] = [];
  for (const draft of drafts) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === draft.kind && sameSpeaker(prev, draft)) {
      const gap = text.slice(prev.charEnd, draft.charStart);
      const gapOk = gap.length <= 8 && /^\s*$/u.test(gap);
      const prevTokens = estimateTokens(prev.nativeText);
      const nextTokens = estimateTokens(draft.nativeText);
      const joined = estimateTokens(text.slice(prev.charStart, draft.charEnd));
      if (gapOk && joined <= maxTokens && (prevTokens < minTokens || nextTokens < minTokens)) {
        prev.charEnd = draft.charEnd;
        prev.nativeText = text.slice(prev.charStart, prev.charEnd);
        if (draft.endMs != null) prev.endMs = draft.endMs;
        continue;
      }
    }
    out.push({ ...draft });
  }
  out.forEach((draft, seq) => {
    draft.seq = seq;
  });
  return out;
}

function draftsFromSpans(
  text: string,
  spans: Span[],
  kind: SegmentDraft["kind"],
  speakerLabel?: string | null,
  startMs?: number | null,
  endMs?: number | null,
): SegmentDraft[] {
  return spans.map((span, seq) => ({
    seq,
    kind,
    charStart: span.start,
    charEnd: span.end,
    nativeText: text.slice(span.start, span.end),
    speakerLabel: speakerLabel ?? null,
    startMs: startMs ?? null,
    endMs: endMs ?? null,
  }));
}

function segmentProse(text: string, kind: SegmentDraft["kind"], maxTokens: number, minTokens: number): SegmentDraft[] {
  const spans: Span[] = [];
  for (const paragraph of paragraphSpans(text)) {
    if (estimateTokens(text.slice(paragraph.start, paragraph.end)) <= maxTokens) spans.push(paragraph);
    else spans.push(...packSentences(text, sentenceSpans(text, paragraph), maxTokens));
  }
  return mergeTiny(text, draftsFromSpans(text, spans, kind), minTokens, maxTokens);
}

function lineSpans(text: string): Span[] {
  const out: Span[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") {
      const end = i > 0 && text[i - 1] === "\r" ? i - 1 : i;
      out.push({ start, end });
      start = i + 1;
    }
  }
  out.push({ start, end: text.length });
  return out;
}

function segmentTranscript(text: string, maxTokens: number, minTokens: number): SegmentDraft[] {
  const turns: { speaker: string | null; span: Span }[] = [];
  for (const line of lineSpans(text)) {
    const raw = text.slice(line.start, line.end);
    if (raw.trim().length === 0) continue;
    const match = /^(\S[^:]{0,78}):[ \t]+(.*)$/.exec(raw);
    if (match) {
      const speech = match[2] ?? "";
      const speechStart = line.start + raw.length - speech.length;
      const trimmed = trimSpan(text, { start: speechStart, end: line.start + raw.length });
      if (trimmed.end <= trimmed.start) continue;
      turns.push({ speaker: (match[1] ?? "").trim(), span: trimmed });
      continue;
    }
    const prev = turns[turns.length - 1];
    const trimmed = trimSpan(text, line);
    if (!prev || trimmed.end <= trimmed.start) continue;
    prev.span = { start: prev.span.start, end: trimmed.end };
  }
  const drafts: SegmentDraft[] = [];
  for (const turn of turns) {
    const pieces =
      estimateTokens(text.slice(turn.span.start, turn.span.end)) <= maxTokens
        ? [turn.span]
        : packSentences(text, sentenceSpans(text, turn.span), maxTokens);
    drafts.push(...draftsFromSpans(text, pieces, "UTTERANCE", turn.speaker));
  }
  return mergeTiny(text, drafts, minTokens, maxTokens);
}

function locateWords(text: string, words: readonly ScribeWord[], cursor: number): { start: number; end: number; wordSpans: Span[] } | null {
  let index = cursor;
  const wordSpans: Span[] = [];
  for (const word of words) {
    if (!word.text) return null;
    const found = text.indexOf(word.text, index);
    if (found < 0) return null;
    wordSpans.push({ start: found, end: found + word.text.length });
    index = found + word.text.length;
  }
  const first = wordSpans[0];
  const last = wordSpans[wordSpans.length - 1];
  if (!first || !last) return null;
  return { start: first.start, end: last.end, wordSpans };
}

function timesFor(words: readonly ScribeWord[], wordSpans: Span[], piece: Span): { startMs: number; endMs: number } {
  const inside: ScribeWord[] = [];
  for (let i = 0; i < wordSpans.length; i++) {
    const span = wordSpans[i]!;
    const word = words[i];
    if (!word) continue;
    if (span.end > piece.start && span.start < piece.end) inside.push(word);
  }
  const chosen = inside.length > 0 ? inside : [...words];
  return {
    startMs: Math.min(...chosen.map((word) => word.startMs)),
    endMs: Math.max(...chosen.map((word) => word.endMs)),
  };
}

function segmentScribe(text: string, words: readonly ScribeWord[], maxTokens: number, minTokens: number): SegmentDraft[] {
  for (const word of words) {
    if (!Number.isFinite(word.startMs) || !Number.isFinite(word.endMs) || word.endMs < word.startMs) {
      throw new MemoryError("invalid", "scribe_timing");
    }
  }
  const groups: { speaker: string | null; words: ScribeWord[] }[] = [];
  for (const word of words) {
    const speaker = word.speakerLabel ?? word.speakerId ?? null;
    const prev = groups[groups.length - 1];
    if (prev && prev.speaker === speaker) prev.words.push(word);
    else groups.push({ speaker, words: [word] });
  }
  const drafts: SegmentDraft[] = [];
  let cursor = 0;
  for (const group of groups) {
    const located = locateWords(text, group.words, cursor);
    if (!located) throw new MemoryError("invalid", "scribe_alignment");
    cursor = located.end;
    const whole = { start: located.start, end: located.end };
    const pieces =
      estimateTokens(text.slice(whole.start, whole.end)) <= maxTokens
        ? [whole]
        : packSentences(text, sentenceSpans(text, whole), maxTokens);
    for (const piece of pieces) {
      const times = timesFor(group.words, located.wordSpans, piece);
      drafts.push({
        seq: drafts.length,
        kind: "UTTERANCE",
        charStart: piece.start,
        charEnd: piece.end,
        nativeText: text.slice(piece.start, piece.end),
        speakerLabel: group.speaker,
        startMs: times.startMs,
        endMs: times.endMs,
      });
    }
  }
  return mergeTiny(text, drafts, minTokens, maxTokens);
}

/** Cut `text` into ordered spans. `text.slice(start, end)` is the native text. The source string is not rewritten. */
export function segmentText(text: string, opts: SegmentTextOptions = {}): SegmentDraft[] {
  const isTranscript = Boolean(opts.mode === "transcript" || (opts.scribeWords && opts.scribeWords.length > 0));
  const maxTokens = opts.maxTokens ?? (isTranscript ? TRANSCRIPT_MAX_TOKENS : SEGMENT_MAX_TOKENS);
  const minTokens = opts.minTokens ?? SEGMENT_MIN_TOKENS;
  if (opts.scribeWords && opts.scribeWords.length > 0) return segmentScribe(text, opts.scribeWords, maxTokens, minTokens);
  if (opts.mode === "transcript") return segmentTranscript(text, maxTokens, minTokens);
  return segmentProse(text, opts.kind ?? "PARAGRAPH", maxTokens, minTokens);
}
