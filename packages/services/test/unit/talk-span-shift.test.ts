import { describe, expect, it } from "vitest";
import { segmentSpanInUnit } from "../../src/talk-view";

const a = "We flew to the moon in December.";
const b = "My wife Susan waited at home with the boys.";
const unit = { text: `${a}\n\n${b}`, sourceSegmentIds: ["s1", "s2"] };
const texts = new Map([["s1", a], ["s2", b]]);

describe("segmentSpanInUnit", () => {
  it("keeps first-segment offsets", () => {
    expect(segmentSpanInUnit(unit, texts, { segmentId: "s1", charStart: 0, charEnd: 6 })).toEqual({ charStart: 0, charEnd: 6 });
  });
  it("shifts a later segment's span into unit coordinates", () => {
    const start = b.indexOf("Susan");
    const shifted = segmentSpanInUnit(unit, texts, { segmentId: "s2", charStart: start, charEnd: start + 5 });
    expect(shifted).not.toBeNull();
    expect(unit.text.slice(shifted!.charStart, shifted!.charEnd)).toBe("Susan");
  });
  it("refuses a span outside the segment or a unit that does not hold the segment", () => {
    expect(segmentSpanInUnit(unit, texts, { segmentId: "s2", charStart: 0, charEnd: b.length + 1 })).toBeNull();
    expect(segmentSpanInUnit({ text: a, sourceSegmentIds: ["s1"] }, texts, { segmentId: "s2", charStart: 0, charEnd: 2 })).toBeNull();
  });
  it("refuses when the unit text no longer matches the segment text", () => {
    const stale = new Map([["s1", a], ["s2", "Changed text after compile."]]);
    expect(segmentSpanInUnit(unit, stale, { segmentId: "s2", charStart: 0, charEnd: 7 })).toBeNull();
  });
});
