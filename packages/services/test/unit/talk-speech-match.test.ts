import { describe, expect, it } from "vitest";
import type { AnswerEnvelope } from "@posthumous/contracts";
import { matchSpeech, parseStoredSpeech, toTalkView, type TalkSpeechLine } from "../../src/talk-view";

const TURN = "00000000-0000-4000-8000-0000000000c1";
const SNAP = "00000000-0000-4000-8000-0000000000c2";

function envelope(utterances: AnswerEnvelope["utterances"]): AnswerEnvelope {
  return {
    turnId: TURN,
    snapshotId: SNAP,
    policyEpoch: 1,
    mode: "MEMORIAL_TEXT",
    disclosure: "AI_REPRESENTATION",
    outcome: "PARTIAL",
    utterances,
  };
}

const grounded = (text: string) => ({ text, kind: "DIRECT" as const, claimIds: [], evidence: [] });
const gap = (text: string) => ({ text, kind: "UNKNOWN" as const, claimIds: [], evidence: [] });

describe("speech lines match utterances by text (T3-16)", () => {
  it("keeps a SPEAK flag on its own line when an earlier screen line was dropped from the envelope", () => {
    // The planner emitted two grounded lines; the envelope kept only the second. Position 0 must not inherit line 0's flag.
    const speech: TalkSpeechLine[] = [
      { text: "A text-only story line.", voice: "TEXT_ONLY", speakText: null },
      { text: "The second story is spoken.", voice: "SPEAK", speakText: "The second story is spoken." },
    ];
    const view = toTalkView({
      locale: "en",
      speech,
      evidence: [],
      suggestions: [],
      visibleUnitIds: [],
      envelope: envelope([grounded("The second story is spoken.")]),
    });
    expect(view.lines[0]).toMatchObject({ text: "The second story is spoken.", voice: "SPEAK" });
  });

  it("keeps a text-only line text-only when a later line is spoken", () => {
    const speech: TalkSpeechLine[] = [
      { text: "A dropped spoken line.", voice: "SPEAK", speakText: "A dropped spoken line." },
      { text: "The kept line is text only.", voice: "TEXT_ONLY", speakText: null },
    ];
    const view = toTalkView({
      locale: "en",
      speech,
      evidence: [],
      suggestions: [],
      visibleUnitIds: [],
      envelope: envelope([grounded("The kept line is text only.")]),
    });
    expect(view.lines[0]?.voice).toBe("TEXT_ONLY");
  });

  it("never speaks an ungrounded utterance even when a SPEAK line has the same text", () => {
    const matched = matchSpeech(
      [gap("I don't know that yet.")],
      [{ text: "I don't know that yet.", voice: "SPEAK", speakText: "I don't know that yet." }],
      "en",
    );
    expect(matched[0]).toMatchObject({ voice: "TEXT_ONLY", speakText: null });
  });

  it("pairs repeated texts in order, each screen line used once", () => {
    const speech: TalkSpeechLine[] = [
      { text: "Same words.", voice: "TEXT_ONLY", speakText: null },
      { text: "Same words.", voice: "SPEAK", speakText: "Same words." },
    ];
    const matched = matchSpeech([grounded("Same words."), grounded("Same words.")], speech, "en");
    // The first utterance takes the first screen line with that text, the second takes the next one.
    expect(matched.map((item) => item.voice)).toEqual(["TEXT_ONLY", "SPEAK"]);
  });

  it("speaks the server speech string, not the screen text, when they differ", () => {
    const matched = matchSpeech(
      [grounded("Your aunt shared a story about this. It is on your screen.")],
      [
        {
          text: "Your aunt shared a story about this. It is on your screen.",
          voice: "SPEAK",
          speakText: "Your aunt shared a story about this. It is on your screen.",
          caption: "Shared by a family member.",
        },
      ],
      "en",
    );
    expect(matched[0]).toMatchObject({ voice: "SPEAK", caption: "Shared by a family member." });
  });

  it("carries the turn id on the listener view", () => {
    const view = toTalkView({
      locale: "en",
      speech: [],
      evidence: [],
      suggestions: [],
      visibleUnitIds: [],
      envelope: envelope([grounded("A line.")]),
    });
    expect(view.turnId).toBe(TURN);
  });
});

describe("stored speech plan", () => {
  it("reads a well-formed plan and drops the rest", () => {
    expect(
      parseStoredSpeech({
        locale: "vi",
        lines: [{ text: "Xin chào.", voice: "SPEAK", speakText: "Xin chào.", caption: null }],
      }),
    ).toEqual({
      locale: "vi",
      lines: [{ text: "Xin chào.", voice: "SPEAK", speakText: "Xin chào.", caption: null }],
    });
    expect(parseStoredSpeech(null)).toBeNull();
    expect(parseStoredSpeech({ locale: "fr", lines: [] })).toBeNull();
    expect(parseStoredSpeech({ locale: "en", lines: [{ text: "x", voice: "LOUD" }] })).toBeNull();
    expect(parseStoredSpeech({ locale: "en", lines: [{ text: "x", voice: "SPEAK", speakText: 7 }] })).toBeNull();
  });
});
