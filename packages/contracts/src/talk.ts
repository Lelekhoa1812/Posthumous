import { z } from "zod";
import { DisclosureSchema, ResponseClassSchema, UtteranceKindSchema } from "./enums";
import { LocaleSchema, UuidSchema } from "./ids";

/**
 * Listener view of one committed turn.
 * Lines and sources come from the envelope the viewer was allowed to commit.
 * The voice flag is kept for later playback. This phase shows captions only.
 */
export const TalkVoiceSchema = z.enum(["SPEAK", "TEXT_ONLY"]);
export type TalkVoice = z.infer<typeof TalkVoiceSchema>;

/** A cited span. The excerpt is that span, whitespace collapsed. The offsets index the cited unit's text. */
export const TalkSourceSchema = z.strictObject({
  unitId: UuidSchema,
  label: z.string().min(1).max(120),
  excerpt: z.string().min(1).max(400),
  charStart: z.number().int().nonnegative(),
  charEnd: z.number().int().positive(),
  date: z.string().min(1).max(40).optional(),
});
export type TalkSource = z.infer<typeof TalkSourceSchema>;

export const TalkLineSchema = z.strictObject({
  text: z.string().min(1).max(1200),
  language: LocaleSchema,
  voice: TalkVoiceSchema,
  kind: UtteranceKindSchema,
  caption: z.string().min(1).max(240).optional(),
  sources: z.array(TalkSourceSchema).max(4),
  /** A narrator sentence that retells the cited lines (ADR 0016 §10). The room shows it first, above her own words. */
  retold: z.literal(true).optional(),
});
export type TalkLine = z.infer<typeof TalkLineSchema>;

export const TalkSuggestionSchema = z.strictObject({
  text: z.string().min(1).max(200),
  unitId: UuidSchema,
});
export type TalkSuggestionView = z.infer<typeof TalkSuggestionSchema>;

/** CRISIS comes from the route classifier, not from the answer text. The room shows static resources for it. */
export const TalkSafetySchema = z.enum(["NONE", "CRISIS"]);
export type TalkSafety = z.infer<typeof TalkSafetySchema>;

/**
 * Metadata for an original archive recording attached to an `ORIGINAL_PLAYBACK` turn (ADR 0007 Rule 1).
 * Contains only safe viewer-facing identifiers and a same-origin playback route — never storage keys or presigned URLs.
 */
export const TalkOriginalClipSchema = z.strictObject({
  assetId: UuidSchema,
  segmentId: UuidSchema,
  startMs: z.number().int().nonnegative().optional(),
  endMs: z.number().int().positive().optional(),
  title: z.string().min(1).max(120),
  audioUrl: z.string().regex(/^\/api\/v1\/talk\/[0-9a-f-]{36}\/turns\/[0-9a-f-]{36}\/original$/i),
});
export type TalkOriginalClip = z.infer<typeof TalkOriginalClipSchema>;

export const TalkAnswerViewSchema = z.strictObject({
  /** The committed turn. The room asks for a line's audio with this id and the line index. */
  turnId: UuidSchema,
  outcome: ResponseClassSchema,
  disclosure: DisclosureSchema,
  safety: TalkSafetySchema.default("NONE"),
  lines: z.array(TalkLineSchema).min(1).max(12),
  suggestions: z.array(TalkSuggestionSchema).max(6),
  originalClip: TalkOriginalClipSchema.optional(),
  /**
   * What the turn reused from the listener's end-of-turn pause, for latency metrics only: `context` the warm
   * evidence pack (T7), `plan` also the speculative answer plan (C-G14). Absent on replays and restores.
   */
  warm: z.enum(["none", "context", "plan"]).optional(),
});
export type TalkAnswerView = z.infer<typeof TalkAnswerViewSchema>;

export const TalkOpenRequestSchema = z.strictObject({
  locale: LocaleSchema,
});
export type TalkOpenRequest = z.infer<typeof TalkOpenRequestSchema>;

/** How many committed turns a reopened room restores. The newest turns are kept. */
export const TALK_RESTORE_LIMIT = 50;

/**
 * One committed turn of an open session, restored when the room reopens after a reload.
 * The view is the same one the answer SSE event carries. The asked text and request id come from the stored turn,
 * since the view itself does not carry the question.
 */
export const TalkRestoredTurnSchema = z.strictObject({
  requestId: UuidSchema,
  asked: z.string().min(1).max(500),
  view: TalkAnswerViewSchema,
  /** The listener's earlier rating of this turn, when they already sent one. */
  rating: z.enum(["HELPFUL", "NOT_RIGHT"]).optional(),
});
export type TalkRestoredTurn = z.infer<typeof TalkRestoredTurnSchema>;

export const TalkOpenResponseSchema = z.strictObject({
  sessionId: UuidSchema,
  locale: LocaleSchema,
  displayName: z.string().min(1).max(200),
  /** True when this listener may hear the memorial's voice: ABAC allows it and the subject has one active Fish voice. */
  voiceAvailable: z.boolean(),
  /** Committed turns of a reused session, oldest first. Restored lines never play audio. A new session has none. */
  turns: z.array(TalkRestoredTurnSchema).max(TALK_RESTORE_LIMIT).default([]),
  /** Up to three opening questions from titled stories this listener may see. Shown only while the room is empty. */
  starters: z.array(TalkSuggestionSchema).max(3).default([]),
});
export type TalkOpenResponse = z.infer<typeof TalkOpenResponseSchema>;

/**
 * What the listener heard of the previous answer when they spoke over the memorial's voice (barge-in).
 * Lines are the answer's screen lines by position. The lines up to lastFullLineIndex were heard; the line at
 * cutLineIndex was playing and is cut, and the lines from it on were not heard. Sent once, on the next turn.
 */
export const TalkHeardSchema = z
  .strictObject({
    turnRequestId: UuidSchema,
    lastFullLineIndex: z.number().int().nonnegative().max(11).nullable(),
    cutLineIndex: z.number().int().nonnegative().max(11).nullable(),
  })
  .refine((heard) => heard.lastFullLineIndex === null || heard.cutLineIndex === null || heard.lastFullLineIndex < heard.cutLineIndex, {
    message: "heard_line_order",
  });
export type TalkHeard = z.infer<typeof TalkHeardSchema>;

export const TalkTurnRequestSchema = z.strictObject({
  requestId: UuidSchema,
  text: z.string().trim().min(1).max(500),
  locale: LocaleSchema,
  heard: TalkHeardSchema.optional(),
});
export type TalkTurnRequest = z.infer<typeof TalkTurnRequestSchema>;

export const TalkSourceDetailSchema = z.strictObject({
  label: z.string().min(1).max(120),
  excerpt: z.string().min(1).max(400),
  date: z.string().min(1).max(40).optional(),
  /** The cited span itself, whitespace collapsed, so the sheet can mark it inside the window. */
  cited: z.string().min(1).max(400).optional(),
  /** The cited story, when the unit maps to an asset the listener may see. */
  storyId: UuidSchema.optional(),
  /** More of the cited story than the sheet window, returned when the listener opens it. */
  storyText: z.string().min(1).max(8000).optional(),
});
export type TalkSourceDetail = z.infer<typeof TalkSourceDetailSchema>;

export const TalkTranscriptSchema = z.strictObject({
  text: z.string().trim().min(1).max(500),
});
export type TalkTranscript = z.infer<typeof TalkTranscriptSchema>;

/** Audio for one SPEAK line of a committed turn. The server reads the text; the client sends only the position. */
export const TalkLineAudioRequestSchema = z.strictObject({
  sessionId: UuidSchema,
  turnId: UuidSchema,
  lineIndex: z.number().int().nonnegative().max(11),
  /** One sentence group of the line, so playback can start before the whole line is synthesised. Absent: the whole line. */
  segment: z.number().int().nonnegative().max(39).optional(),
  /** The listener's speaking pace for the memorial's voice. A closed choice, never a number; absent means normal. */
  pace: z.enum(["slow", "normal", "fast"]).optional(),
});
export type TalkLineAudioRequest = z.infer<typeof TalkLineAudioRequestSchema>;

/** Original archive recording for an `ORIGINAL_PLAYBACK` committed turn (ADR 0007 Rule 1). */
export const TalkOriginalClipRequestSchema = z.strictObject({
  sessionId: UuidSchema,
  turnId: UuidSchema,
});
export type TalkOriginalClipRequest = z.infer<typeof TalkOriginalClipRequestSchema>;

/** A thinking cue: a position in the fixed catalogue for one language. The server holds the words; the client names neither. */
export const TalkCueRequestSchema = z.strictObject({
  sessionId: UuidSchema,
  locale: z.enum(["en", "vi"]),
  cueIndex: z.number().int().nonnegative().max(7),
});
export type TalkCueRequest = z.infer<typeof TalkCueRequestSchema>;

export const TalkGateSchema = z.strictObject({
  state: z.enum(["open", "closed", "unpublished"]),
  subjectId: UuidSchema,
  displayName: z.string().min(1).max(200),
});
export type TalkGate = z.infer<typeof TalkGateSchema>;
