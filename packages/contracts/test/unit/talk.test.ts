import { describe, expect, it } from "vitest";
import { TALK_RESTORE_LIMIT, TalkAnswerViewSchema, TalkLineAudioRequestSchema, TalkOpenResponseSchema, TalkSourceDetailSchema } from "../../src/index";

const SESSION = "018f6b2e-7b6a-7000-8000-000000000001";
const TURN = "018f6b2e-7b6a-7000-8000-000000000002";
const UNIT = "018f6b2e-7b6a-7000-8000-000000000003";

const line = {
  text: "The river market sold mangoes on Sunday mornings.",
  language: "en",
  voice: "SPEAK",
  kind: "DIRECT",
  sources: [],
};

const view = {
  turnId: TURN,
  outcome: "ANSWER",
  disclosure: "AI_REPRESENTATION",
  lines: [line],
  suggestions: [{ text: "Tell me more.", unitId: UNIT }],
};

describe("talk answer view", () => {
  it("accepts a committed view that carries its turn id", () => {
    expect(TalkAnswerViewSchema.safeParse(view).success).toBe(true);
  });

  it("requires the turn id, since the room asks for line audio with it", () => {
    const { turnId: _omit, ...withoutTurn } = view;
    expect(TalkAnswerViewSchema.safeParse(withoutTurn).success).toBe(false);
  });

  it("rejects a turn id that is not a UUID", () => {
    expect(TalkAnswerViewSchema.safeParse({ ...view, turnId: "turn-1" }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(TalkAnswerViewSchema.safeParse({ ...view, audioUrl: "https://example.test/a.wav" }).success).toBe(false);
  });
});

describe("talk open response", () => {
  const open = { sessionId: SESSION, locale: "en", displayName: "Aunt Lan" };

  it("requires voiceAvailable", () => {
    expect(TalkOpenResponseSchema.safeParse(open).success).toBe(false);
  });

  it("accepts both voice states", () => {
    expect(TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: true }).success).toBe(true);
    expect(TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: false }).success).toBe(true);
  });

  it("rejects a non-boolean voiceAvailable", () => {
    expect(TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: "yes" }).success).toBe(false);
  });

  it("defaults to no restored turns, so a new session needs none", () => {
    const parsed = TalkOpenResponseSchema.parse({ ...open, voiceAvailable: false });
    expect(parsed.turns).toEqual([]);
  });

  it("carries restored turns with the question and the same view the answer event carries", () => {
    const restored = { requestId: TURN, asked: "What did they sell at the market?", view };
    const parsed = TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: true, turns: [restored] });
    expect(parsed.success).toBe(true);
  });

  it("rejects a restored turn without its question", () => {
    const { asked: _omit, ...withoutAsked } = { requestId: TURN, asked: "q", view };
    expect(TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: true, turns: [withoutAsked] }).success).toBe(false);
  });

  it("rejects more restored turns than the restore limit", () => {
    const restored = { requestId: TURN, asked: "q", view };
    const turns = Array.from({ length: TALK_RESTORE_LIMIT + 1 }, () => restored);
    expect(TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: true, turns }).success).toBe(false);
  });

  it("rejects an unknown key on a restored turn", () => {
    const restored = { requestId: TURN, asked: "q", view, audioUrl: "https://example.test/a.wav" };
    expect(TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: true, turns: [restored] }).success).toBe(false);
  });

  it("carries a prior rating on a restored turn so the room can keep the thanks", () => {
    const restored = { requestId: TURN, asked: "What did they sell at the market?", view, rating: "HELPFUL" };
    const parsed = TalkOpenResponseSchema.safeParse({ ...open, voiceAvailable: true, turns: [restored] });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.turns[0]?.rating).toBe("HELPFUL");
  });
});

describe("talk line audio request", () => {
  const request = { sessionId: SESSION, turnId: TURN, lineIndex: 0 };

  it("accepts a position within the twelve-line limit", () => {
    expect(TalkLineAudioRequestSchema.safeParse(request).success).toBe(true);
    expect(TalkLineAudioRequestSchema.safeParse({ ...request, lineIndex: 11 }).success).toBe(true);
  });

  it("rejects a line index outside 0 to 11", () => {
    expect(TalkLineAudioRequestSchema.safeParse({ ...request, lineIndex: 12 }).success).toBe(false);
    expect(TalkLineAudioRequestSchema.safeParse({ ...request, lineIndex: -1 }).success).toBe(false);
  });

  it("rejects a fractional or non-numeric line index", () => {
    expect(TalkLineAudioRequestSchema.safeParse({ ...request, lineIndex: 1.5 }).success).toBe(false);
    expect(TalkLineAudioRequestSchema.safeParse({ ...request, lineIndex: "1" }).success).toBe(false);
  });

  it("rejects text, so the client cannot send its own words to be spoken", () => {
    expect(TalkLineAudioRequestSchema.safeParse({ ...request, text: "Anything I like." }).success).toBe(false);
    expect(TalkLineAudioRequestSchema.safeParse({ ...request, speakText: "Anything I like." }).success).toBe(false);
  });

  it("requires both the session and the turn", () => {
    expect(TalkLineAudioRequestSchema.safeParse({ turnId: TURN, lineIndex: 0 }).success).toBe(false);
    expect(TalkLineAudioRequestSchema.safeParse({ sessionId: SESSION, lineIndex: 0 }).success).toBe(false);
  });
});

describe("talk source detail", () => {
  it("accepts a window with the cited span marked for the sheet", () => {
    expect(
      TalkSourceDetailSchema.safeParse({
        label: "Garden letter",
        excerpt: "Before THE CITED SPAN after.",
        cited: "THE CITED SPAN",
      }).success,
    ).toBe(true);
  });

  it("still accepts a window with no cited span, for older sheets", () => {
    expect(TalkSourceDetailSchema.safeParse({ label: "Garden letter", excerpt: "Before and after." }).success).toBe(true);
  });

  it("accepts a story id so the sheet can open more of the cited story", () => {
    expect(
      TalkSourceDetailSchema.safeParse({
        label: "Garden letter",
        excerpt: "Before and after.",
        storyId: UNIT,
      }).success,
    ).toBe(true);
  });
});
