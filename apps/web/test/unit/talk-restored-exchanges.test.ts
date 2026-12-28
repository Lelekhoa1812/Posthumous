import { describe, expect, it } from "vitest";
import type { TalkRestoredTurn } from "@posthumous/contracts";
import {
  dropRestoreIssue,
  exchangesFromRestored,
  keepEarlyPlaybackDuringRestore,
  restoredDropExchange,
  shouldPlayRestoredDrop,
  spokenTurnAfterRestore,
} from "../../src/lib/talk/restored-exchanges";

const REQUEST_A = "018f6b2e-7b6a-7000-8000-0000000000a1";
const REQUEST_B = "018f6b2e-7b6a-7000-8000-0000000000b1";
const TURN_A = "018f6b2e-7b6a-7000-8000-0000000000a2";
const TURN_B = "018f6b2e-7b6a-7000-8000-0000000000b2";
const UNIT = "018f6b2e-7b6a-7000-8000-0000000000c1";

function restored(requestId: string, turnId: string, asked: string, text: string, voice: "SPEAK" | "TEXT_ONLY"): TalkRestoredTurn {
  return {
    requestId,
    asked,
    view: {
      turnId,
      outcome: "ANSWER",
      disclosure: "AI_REPRESENTATION",
      safety: "NONE",
      lines: [{ text, language: "en", voice, kind: "DIRECT", sources: [] }],
      suggestions: [{ text: "Tell me more.", unitId: UNIT }],
    },
  };
}

describe("restored talk exchanges", () => {
  it("returns an empty room when nothing was committed", () => {
    expect(exchangesFromRestored([])).toEqual([]);
  });

  it("keeps the order given, with each question and its committed lines", () => {
    const exchanges = exchangesFromRestored([
      restored(REQUEST_A, TURN_A, "What did they sell?", "Mangoes on Sunday.", "TEXT_ONLY"),
      restored(REQUEST_B, TURN_B, "Where was the market?", "By the river.", "TEXT_ONLY"),
    ]);
    expect(exchanges.map((item) => item.asked)).toEqual(["What did they sell?", "Where was the market?"]);
    expect(exchanges[0]).toMatchObject({
      requestId: REQUEST_A,
      status: "answered",
      code: null,
      turnId: TURN_A,
      safety: "NONE",
      suggestions: [{ text: "Tell me more.", unitId: UNIT }],
    });
    expect(exchanges[0]!.lines[0]).toMatchObject({ text: "Mangoes on Sunday." });
  });

  it("restores spoken lines as answered text without a playing state", () => {
    const [exchange] = exchangesFromRestored([restored(REQUEST_A, TURN_A, "Hello?", "Hello there.", "SPEAK")]);
    expect(exchange!.status).toBe("answered");
    expect(exchange!.lines[0]!.voice).toBe("SPEAK");
  });

  it("does not mutate the input turns", () => {
    const turns = [restored(REQUEST_A, TURN_A, "Hello?", "Hello there.", "TEXT_ONLY")];
    const before = JSON.stringify(turns);
    exchangesFromRestored(turns);
    expect(JSON.stringify(turns)).toBe(before);
  });

  it("keeps a prior rating so the room can show that the reply was already noted", () => {
    const [exchange] = exchangesFromRestored([{ ...restored(REQUEST_A, TURN_A, "Hello?", "Hello there.", "TEXT_ONLY"), rating: "NOT_RIGHT" }]);
    expect(exchange!.rating).toBe("NOT_RIGHT");
  });

  it("keeps an abstain outcome so the room can offer Ask differently after reload", () => {
    const turn = restored(REQUEST_A, TURN_A, "What did they sell?", "Their stories do not say.", "TEXT_ONLY");
    const [exchange] = exchangesFromRestored([{ ...turn, view: { ...turn.view, outcome: "ABSTAIN" } }]);
    expect(exchange!.outcome).toBe("ABSTAIN");
  });

  it("restores a committed answer for the dropped request without asking again", () => {
    const turn = restored(REQUEST_A, TURN_A, "What did they sell?", "Mangoes on Sunday.", "TEXT_ONLY");
    const exchange = restoredDropExchange([turn], REQUEST_A);
    expect(exchange).toMatchObject({
      requestId: REQUEST_A,
      status: "answered",
      code: null,
      turnId: TURN_A,
    });
    expect(exchange?.lines[0]).toMatchObject({ text: "Mangoes on Sunday." });
  });

  it("leaves an unknown drop unknown when that question was not committed", () => {
    const turn = restored(REQUEST_A, TURN_A, "What did they sell?", "Mangoes on Sunday.", "TEXT_ONLY");
    expect(restoredDropExchange([turn], REQUEST_B)).toBeNull();
    expect(restoredDropExchange([], REQUEST_A)).toBeNull();
  });

  it("keeps a clarify outcome so the room can offer Ask differently after reload", () => {
    const turn = restored(REQUEST_A, TURN_A, "Which market?", "Do you mean the Sunday market or the river market?", "TEXT_ONLY");
    const [exchange] = exchangesFromRestored([{ ...turn, view: { ...turn.view, outcome: "CLARIFY" } }]);
    expect(exchange!.outcome).toBe("CLARIFY");
  });
});

describe("drop restore issue", () => {
  it("names an ended conversation when restore can no longer read the session", () => {
    expect(dropRestoreIssue(false, false)).toBe("session_unavailable");
  });

  it("keeps an unknown drop when the session can still restore", () => {
    expect(dropRestoreIssue(false, true)).toBe("turn_unknown");
  });

  it("shows the stored answer when the dropped request was committed", () => {
    expect(dropRestoreIssue(true, true)).toBeNull();
  });
});

describe("playback after a restored drop", () => {
  it("plays a this-visit restored spoken answer when voice is on and no line has started", () => {
    expect(shouldPlayRestoredDrop(true, false, "NONE")).toBe(true);
  });

  it("does not replay a restored answer when early line playback already started", () => {
    expect(shouldPlayRestoredDrop(true, true, "NONE")).toBe(false);
  });

  it("keeps early spoken playback while a dropped answer is being restored", () => {
    expect(keepEarlyPlaybackDuringRestore(true)).toBe(true);
  });

  it("does not keep playback when no line has started", () => {
    expect(keepEarlyPlaybackDuringRestore(false)).toBe(false);
  });

  it("does not play a restored answer when voice is off or the reply is a crisis", () => {
    expect(shouldPlayRestoredDrop(false, false, "NONE")).toBe(false);
    expect(shouldPlayRestoredDrop(true, false, "CRISIS")).toBe(false);
  });
});

describe("spoken turn after a restored drop", () => {
  it("closes the restored spoken question so later speech is a new question", () => {
    const open = { requestId: REQUEST_A, text: "When did she retire?", speechEndMs: 1_000, heard: null, stopped: false };
    expect(spokenTurnAfterRestore(open, REQUEST_A)).toBeNull();
  });

  it("leaves a different open spoken question in place", () => {
    const open = { requestId: REQUEST_B, text: "Where did she live?", speechEndMs: 1_000, heard: null, stopped: false };
    expect(spokenTurnAfterRestore(open, REQUEST_A)).toEqual(open);
  });
});
