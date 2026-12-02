import { textLanguage, type OutputLine } from "@posthumous/answer";
import {
  TalkAnswerViewSchema,
  type AnswerEnvelope,
  type TalkAnswerView,
  type TalkLine,
  type TalkSafety,
  type TalkSource,
  type TalkSuggestionView,
} from "@posthumous/contracts";

/** One resolved citation: the cited unit, and the verified span of its text. */
export type TalkEvidence = {
  /** storyCitationKey of the envelope's ref (segment coordinates), for matching evidence back to citations. */
  refKey?: string;
  segmentId: string;
  unitId: string;
  label: string;
  excerpt: string;
  charStart: number;
  charEnd: number;
  date?: string;
};

export type TalkSpeechLine = {
  voice: OutputLine["voice"];
  caption?: string | null;
};

export type TalkViewInput = {
  envelope: AnswerEnvelope;
  /** Screen lines from this turn. Empty on a replay, which keeps every line TEXT_ONLY. */
  speech: readonly TalkSpeechLine[];
  evidence: readonly TalkEvidence[];
  suggestions: readonly { text: string; unitId: string }[];
  /** Units this viewer can read right now. */
  visibleUnitIds: readonly string[];
  locale: "en" | "vi";
  safety?: TalkSafety;
};

const GROUNDED = new Set(["DIRECT", "CORROBORATED"]);
const EXCERPT_MAX = 400;

export function storyLabel(title: string | null | undefined, locale: "en" | "vi"): string {
  const clean = title?.replace(/\s+/g, " ").trim() ?? "";
  if (clean) return clean.slice(0, 120);
  return locale === "vi" ? "Câu chuyện của họ" : "Their story";
}

export function storyDate(text: string | null | undefined, time: Date | string | null | undefined): string | undefined {
  const written = text?.replace(/\s+/g, " ").trim() ?? "";
  if (written) return written.slice(0, 40);
  if (!time) return undefined;
  const date = time instanceof Date ? time : new Date(time);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

function validSpan(text: string, start: number | undefined, end: number | undefined): start is number {
  return start != null && end != null && Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= text.length;
}

/** The cited span, whitespace collapsed. Null when the offsets do not fit the text. */
export function spanExcerpt(text: string, start: number | undefined, end: number | undefined): string | null {
  if (!validSpan(text, start, end)) return null;
  const clean = text.slice(start, end).replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, EXCERPT_MAX) : null;
}

/**
 * The span with a little context on each side, for the source sheet.
 * The span itself is kept whole when it fits; context fills the rest of the 400 characters.
 */
export function storyWindow(text: string, start: number, end: number): string | null {
  if (!validSpan(text, start, end)) return null;
  const room = Math.max(0, EXCERPT_MAX - (end - start));
  const pad = Math.min(160, Math.floor(room / 2));
  const clean = text.slice(Math.max(0, start - pad), Math.min(text.length, end + pad)).replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, EXCERPT_MAX) : null;
}

export type CitationCandidate = { unitId: string; text: string };

/**
 * Pick the unit a citation span points at.
 * A segment can sit in more than one active unit. Offsets only mean something inside the cited unit,
 * so the span resolves only when every candidate that holds it shows the same text.
 * When the candidates disagree, or none holds the span, the citation is dropped rather than guessed.
 */
export function resolveCitation(
  candidates: readonly CitationCandidate[],
  span: { charStart?: number; charEnd?: number },
): { unitId: string; excerpt: string; charStart: number; charEnd: number } | null {
  const { charStart, charEnd } = span;
  if (charStart == null || charEnd == null) return null;
  const found: { unitId: string; excerpt: string }[] = [];
  for (const candidate of candidates) {
    const excerpt = spanExcerpt(candidate.text, charStart, charEnd);
    if (excerpt) found.push({ unitId: candidate.unitId, excerpt });
  }
  if (found.length === 0) return null;
  if (new Set(found.map((item) => item.excerpt)).size > 1) return null;
  const first = found[0]!;
  return { unitId: first.unitId, excerpt: first.excerpt, charStart, charEnd };
}

/**
 * Map a span in one segment's text into the text of a unit built from that segment.
 * A window unit joins its segments' texts with a blank line, in source order (memory compile).
 * Returns null unless the shifted slice of the unit equals the slice of the segment.
 */
export function segmentSpanInUnit(
  unit: { text: string; sourceSegmentIds: readonly string[] },
  segmentTexts: ReadonlyMap<string, string>,
  ref: { segmentId: string; charStart?: number; charEnd?: number },
): { charStart: number; charEnd: number } | null {
  const { charStart, charEnd } = ref;
  if (charStart == null || charEnd == null || !Number.isInteger(charStart) || !Number.isInteger(charEnd)) return null;
  const own = segmentTexts.get(ref.segmentId);
  if (own == null || charStart < 0 || charEnd <= charStart || charEnd > own.length) return null;
  let offset = 0;
  for (const id of unit.sourceSegmentIds) {
    if (id === ref.segmentId) {
      const start = offset + charStart;
      const end = offset + charEnd;
      return unit.text.slice(start, end) === own.slice(charStart, charEnd) ? { charStart: start, charEnd: end } : null;
    }
    const text = segmentTexts.get(id);
    if (text == null) return null;
    offset += text.length + 2;
  }
  return null;
}

export function storyCitationKey(ref: { segmentId: string; charStart?: number; charEnd?: number }): string {
  return `${ref.segmentId}:${ref.charStart ?? "-"}:${ref.charEnd ?? "-"}`;
}

function lineLanguage(text: string, locale: "en" | "vi"): "en" | "vi" {
  const detected = textLanguage(text);
  return detected === "en" || detected === "vi" ? detected : locale;
}

function sourcesFor(
  refs: readonly { segmentId: string; charStart?: number; charEnd?: number }[],
  evidence: readonly TalkEvidence[],
): TalkSource[] {
  const byKey = new Map(evidence.map((item) => [item.refKey ?? storyCitationKey(item), item]));
  const out: TalkSource[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const item = byKey.get(storyCitationKey(ref));
    if (!item) continue;
    const key = `${item.unitId}:${item.charStart}:${item.charEnd}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const source: TalkSource = {
      unitId: item.unitId,
      label: item.label.slice(0, 120),
      excerpt: item.excerpt,
      charStart: item.charStart,
      charEnd: item.charEnd,
    };
    if (item.date) source.date = item.date;
    out.push(source);
    if (out.length === 4) break;
  }
  return out;
}

/** Map a committed envelope to the listener view. Evidence that is not on the envelope is dropped. */
export function toTalkView(input: TalkViewInput): TalkAnswerView {
  let speechIndex = 0;
  const lines: TalkLine[] = input.envelope.utterances.map((utterance) => {
    const grounded = GROUNDED.has(utterance.kind);
    const speech = grounded ? input.speech[speechIndex++] : undefined;
    const caption = speech?.caption?.trim();
    const line: TalkLine = {
      text: utterance.text,
      language: lineLanguage(utterance.text, input.locale),
      voice: speech?.voice === "SPEAK" ? "SPEAK" : "TEXT_ONLY",
      kind: utterance.kind,
      sources: grounded ? sourcesFor(utterance.evidence, input.evidence) : [],
    };
    if (caption) line.caption = caption.slice(0, 240);
    return line;
  });
  const visible = new Set(input.visibleUnitIds);
  const suggestions: TalkSuggestionView[] = [];
  for (const item of input.suggestions) {
    const text = item.text.trim();
    if (!text || text.length > 200 || !visible.has(item.unitId)) continue;
    suggestions.push({ text, unitId: item.unitId });
    if (suggestions.length === 6) break;
  }
  return TalkAnswerViewSchema.parse({
    outcome: input.envelope.outcome,
    disclosure: input.envelope.disclosure,
    safety: input.safety ?? "NONE",
    lines,
    suggestions,
  });
}
