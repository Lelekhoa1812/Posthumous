import { describe, expect, it } from "vitest";
import { heardAtBargeIn, type HeardLine } from "../../src/lib/talk/heard";

const SPEAK = { voice: "SPEAK" } as const satisfies HeardLine;
const TEXT = { voice: "TEXT_ONLY" } as const satisfies HeardLine;

/** Four screen lines: 0 and 1 SPEAK, 2 TEXT_ONLY, 3 SPEAK. */
const lines: HeardLine[] = [SPEAK, SPEAK, TEXT, SPEAK];

describe("heardAtBargeIn while a group is playing", () => {
  it("cuts the playing line and marks it and every later line, keeping earlier lines heard", () => {
    const result = heardAtBargeIn({ lines, playing: { index: 1, segment: 0, playedMs: 1400 }, lastFinished: 0 });
    expect(result.cut).toEqual({ lineIndex: 1, segment: 0, playedMs: 1400 });
    expect(result.heard).toEqual({ lastFullLineIndex: 0, cutLineIndex: 1 });
    expect(result.unheard).toEqual([1, 2, 3]);
  });

  it("records the group the listener was in when the line has several groups", () => {
    const result = heardAtBargeIn({ lines, playing: { index: 3, segment: 2, playedMs: 220 }, lastFinished: 1 });
    expect(result.cut).toEqual({ lineIndex: 3, segment: 2, playedMs: 220 });
    expect(result.unheard).toEqual([3]);
  });

  it("counts the text-only lines before the cut as read, so the last full line is the one before the cut", () => {
    const result = heardAtBargeIn({ lines, playing: { index: 3, segment: 0, playedMs: 0 }, lastFinished: 1 });
    expect(result.heard).toEqual({ lastFullLineIndex: 2, cutLineIndex: 3 });
  });

  it("marks nothing as cut at the first line when it is the one playing", () => {
    const result = heardAtBargeIn({ lines, playing: { index: 0, segment: 0, playedMs: 50 }, lastFinished: null });
    expect(result.heard).toEqual({ lastFullLineIndex: null, cutLineIndex: 0 });
    expect(result.unheard).toEqual([0, 1, 2, 3]);
  });
});

describe("heardAtBargeIn between groups", () => {
  it("treats the next SPEAK line as not played when the previous line finished", () => {
    const result = heardAtBargeIn({ lines, playing: null, lastFinished: 1 });
    expect(result.cut).toEqual({ lineIndex: 3, segment: 0, playedMs: 0 });
    expect(result.heard).toEqual({ lastFullLineIndex: 2, cutLineIndex: 3 });
    expect(result.unheard).toEqual([3]);
  });

  it("does not mark a finished line, even when the next line has not started", () => {
    const result = heardAtBargeIn({ lines, playing: null, lastFinished: 0 });
    expect(result.unheard).not.toContain(0);
    expect(result.cut?.lineIndex).toBe(1);
  });

  it("cuts the same line when its later group was still to come", () => {
    const result = heardAtBargeIn({ lines, playing: null, lastFinished: 0 });
    expect(result.cut?.lineIndex).toBe(1);
    expect(result.unheard).toEqual([1, 2, 3]);
  });

  it("reports no cut when every SPEAK line has finished", () => {
    const result = heardAtBargeIn({ lines, playing: null, lastFinished: 3 });
    expect(result.cut).toBeNull();
    expect(result.unheard).toEqual([]);
    expect(result.heard.cutLineIndex).toBeNull();
  });

  it("reports no cut when the answer has no SPEAK lines", () => {
    const result = heardAtBargeIn({ lines: [TEXT, TEXT], playing: null, lastFinished: null });
    expect(result.cut).toBeNull();
    expect(result.unheard).toEqual([]);
  });
});
