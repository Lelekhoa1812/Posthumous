import { sentenceLanguage, textLanguage, type OutputLine } from "@posthumous/answer";
import {
  TalkAnswerViewSchema,
  TalkOriginalClipSchema,
  UuidSchema,
  type AnswerEnvelope,
  type TalkAnswerView,
  type TalkLine,
  type TalkOriginalClip,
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

/**
 * One screen line of a turn, as the voice planner left it. Lines are matched to utterances by their text,
 * never by position: the envelope drops utterances that fail validation, so positions drift (T3-16).
 */
export type TalkSpeechLine = {
  text: string;
  voice: OutputLine["voice"];
  /** The only string that may be spoken for this line. Null when the line stays text-only. */
  speakText: string | null;
  caption?: string | null;
};

/** The speech plan of a committed turn, stored with it so a replay and the audio route read the same plan. */
export type StoredSpeech = { locale: "en" | "vi"; lines: TalkSpeechLine[] };

/** Reads the stored plan. Anything that does not match the shape is no plan, so every line stays text-only. */
export function parseStoredSpeech(raw: unknown): StoredSpeech | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as { locale?: unknown; lines?: unknown };
  if (record.locale !== "en" && record.locale !== "vi") return null;
  if (!Array.isArray(record.lines)) return null;
  const lines: TalkSpeechLine[] = [];
  for (const item of record.lines) {
    if (!item || typeof item !== "object") return null;
    const line = item as { text?: unknown; voice?: unknown; speakText?: unknown; caption?: unknown };
    if (typeof line.text !== "string") return null;
    if (line.voice !== "SPEAK" && line.voice !== "TEXT_ONLY") return null;
    if (line.speakText !== null && line.speakText !== undefined && typeof line.speakText !== "string") return null;
    lines.push({
      text: line.text,
      voice: line.voice,
      speakText: typeof line.speakText === "string" ? line.speakText : null,
      caption: typeof line.caption === "string" ? line.caption : null,
    });
  }
  return { locale: record.locale, lines };
}

/** The listener's view of one utterance: its voice, the server speech string, the caption and the language. */
export type MatchedSpeech = {
  voice: "SPEAK" | "TEXT_ONLY";
  speakText: string | null;
  caption: string | null;
  language: "en" | "vi";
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
  /** Authorised original archive recording metadata for `ORIGINAL_PLAYBACK` turns (never S3 keys or presigned URLs). */
  originalClip?: TalkOriginalClip;
  /** Optional session id used to build `originalClip` metadata when `originalClip` is not pre-resolved. */
  sessionId?: string;
  /** Optional archive recording title when building `originalClip` metadata from `envelope.originalClip`. */
  originalClipTitle?: string | null;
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

/** The cited story id, when the unit maps to an asset. */
export function citationStoryId(assetId: string | null | undefined): string | undefined {
  const parsed = UuidSchema.safeParse(assetId);
  return parsed.success ? parsed.data : undefined;
}

/** More of the cited story than the 400-character sheet window. */
export function citationStoryText(text: string, max = 8000): string | undefined {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length <= max ? clean : clean.slice(0, max);
}

export function lineLanguage(text: string, locale: "en" | "vi"): "en" | "vi" {
  const detected = sentenceLanguage(text) ?? textLanguage(text);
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

/**
 * Match each utterance of a committed envelope to its screen line. Only grounded utterances can be spoken.
 * A line matches the first unused screen line with the same text, so dropped or reordered utterances cannot shift a voice flag.
 */
export function matchSpeech(
  utterances: readonly { text: string; kind: string }[],
  speech: readonly TalkSpeechLine[],
  locale: "en" | "vi",
): MatchedSpeech[] {
  const used = new Array<boolean>(speech.length).fill(false);
  return utterances.map((utterance) => {
    const language = lineLanguage(utterance.text, locale);
    const textOnly: MatchedSpeech = { voice: "TEXT_ONLY", speakText: null, caption: null, language };
    if (!GROUNDED.has(utterance.kind)) return textOnly;
    const index = speech.findIndex((line, i) => !used[i] && line.text === utterance.text);
    if (index < 0) return textOnly;
    used[index] = true;
    const line = speech[index]!;
    const speakable = line.voice === "SPEAK" && typeof line.speakText === "string" && line.speakText.trim().length > 0;
    const caption = line.caption?.trim() ? line.caption.trim() : null;
    return {
      voice: speakable ? "SPEAK" : "TEXT_ONLY",
      speakText: speakable ? line.speakText : null,
      caption,
      language,
    };
  });
}

/** Build a single listener-facing line from a committed utterance, matched speech plan, and resolved evidence. */
export function buildTalkLine(
  utterance: AnswerEnvelope["utterances"][number],
  speech: MatchedSpeech,
  evidence: readonly TalkEvidence[],
): TalkLine {
  const grounded = GROUNDED.has(utterance.kind);
  const line: TalkLine = {
    text: utterance.text,
    language: speech.language,
    voice: speech.voice,
    kind: utterance.kind,
    sources: grounded ? sourcesFor(utterance.evidence, evidence) : [],
  };
  if (speech.caption) line.caption = speech.caption.slice(0, 240);
  if (grounded && utterance.retold) line.retold = true;
  return line;
}

/** Builds safe viewer-facing `originalClip` metadata for an `ORIGINAL_PLAYBACK` turn (zero storage keys or presigned URLs). */
export function buildOriginalClipView(input: {
  sessionId: string;
  turnId: string;
  assetId: string;
  segmentId: string;
  startMs?: number;
  endMs?: number;
  title?: string | null;
  locale: "en" | "vi";
}): TalkOriginalClip {
  const startMs =
    typeof input.startMs === "number" && Number.isFinite(input.startMs) && input.startMs >= 0
      ? Math.round(input.startMs)
      : undefined;
  const endMs =
    typeof input.endMs === "number" && Number.isFinite(input.endMs) && input.endMs > 0
      ? Math.round(input.endMs)
      : undefined;
  return TalkOriginalClipSchema.parse({
    assetId: input.assetId,
    segmentId: input.segmentId,
    ...(startMs !== undefined && endMs !== undefined && endMs > startMs ? { startMs, endMs } : {}),
    title: storyLabel(input.title, input.locale),
    audioUrl: `/api/v1/talk/${input.sessionId}/turns/${input.turnId}/original`,
  });
}

/** Map a committed envelope to the listener view. Evidence that is not on the envelope is dropped. */
export function toTalkView(input: TalkViewInput): TalkAnswerView {
  const matched = matchSpeech(input.envelope.utterances, input.speech, input.locale);
  const lines: TalkLine[] = input.envelope.utterances.map((utterance, index) =>
    buildTalkLine(utterance, matched[index]!, input.evidence),
  );
  const visible = new Set(input.visibleUnitIds);
  const suggestions: TalkSuggestionView[] = [];
  for (const item of input.suggestions) {
    const text = item.text.trim();
    if (!text || text.length > 200 || !visible.has(item.unitId)) continue;
    suggestions.push({ text, unitId: item.unitId });
    if (suggestions.length === 6) break;
  }
  let originalClip: TalkOriginalClip | undefined;
  if (input.envelope.outcome === "ORIGINAL_PLAYBACK") {
    if (input.originalClip) {
      originalClip = input.originalClip;
    } else if (
      input.sessionId &&
      input.envelope.originalClip &&
      input.envelope.originalClip.startMs != null &&
      input.envelope.originalClip.endMs != null &&
      input.envelope.originalClip.endMs > input.envelope.originalClip.startMs
    ) {
      const candidate = TalkOriginalClipSchema.safeParse({
        assetId: input.envelope.originalClip.assetId,
        segmentId: input.envelope.originalClip.segmentId,
        startMs: Math.round(input.envelope.originalClip.startMs),
        endMs: Math.round(input.envelope.originalClip.endMs),
        title: storyLabel(input.originalClipTitle, input.locale),
        audioUrl: `/api/v1/talk/${input.sessionId}/turns/${input.envelope.turnId}/original`,
      });
      if (candidate.success) originalClip = candidate.data;
    }
  }
  return TalkAnswerViewSchema.parse({
    turnId: input.envelope.turnId,
    outcome: input.envelope.outcome,
    disclosure: input.envelope.disclosure,
    safety: input.safety ?? "NONE",
    lines,
    suggestions,
    ...(originalClip ? { originalClip } : {}),
  });
}
