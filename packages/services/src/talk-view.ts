import { textLanguage, type OutputLine } from "@posthumous/answer";
import {
  TalkAnswerViewSchema,
  type AnswerEnvelope,
  type TalkAnswerView,
  type TalkLine,
  type TalkSource,
  type TalkSuggestionView,
} from "@posthumous/contracts";

export type TalkEvidence = {
  segmentId: string;
  unitId: string;
  label: string;
  text: string;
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
};

const GROUNDED = new Set(["DIRECT", "CORROBORATED"]);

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

export function storyExcerpt(text: string, start?: number, end?: number): string | null {
  const ranged = start != null && end != null && start >= 0 && end > start && end <= text.length;
  const slice = ranged ? text.slice(start, end) : text;
  const clean = slice.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return clean.slice(0, 400);
}

function lineLanguage(text: string, locale: "en" | "vi"): "en" | "vi" {
  const detected = textLanguage(text);
  return detected === "en" || detected === "vi" ? detected : locale;
}

function sourcesFor(segmentIds: readonly { segmentId: string; charStart?: number; charEnd?: number }[], evidence: readonly TalkEvidence[]): TalkSource[] {
  const bySegment = new Map(evidence.map((item) => [item.segmentId, item]));
  const out: TalkSource[] = [];
  const seen = new Set<string>();
  for (const ref of segmentIds) {
    const item = bySegment.get(ref.segmentId);
    if (!item || seen.has(item.unitId)) continue;
    const excerpt = storyExcerpt(item.text, ref.charStart, ref.charEnd);
    if (!excerpt) continue;
    seen.add(item.unitId);
    const source: TalkSource = { unitId: item.unitId, label: item.label.slice(0, 120), excerpt };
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
    lines,
    suggestions,
  });
}
