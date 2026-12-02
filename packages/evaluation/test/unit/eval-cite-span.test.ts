import { describe, expect, it } from "vitest";
import { quoteFileSpan } from "../../src/eval/adapter-live";
import { fileSpanToUnit } from "../../src/eval/spans";

describe("quote file span", () => {
  const spans = [
    { charStart: 1000, charEnd: 1010 },
    { charStart: 2000, charEnd: 2005 },
  ];

  it("maps a quote in the first piece onto the source file", () => {
    expect(quoteFileSpan(spans, 0, 4)).toEqual({ charStart: 1000, charEnd: 1004 });
  });

  it("maps a quote in a later piece", () => {
    expect(quoteFileSpan(spans, 12, 14)).toEqual({ charStart: 2002, charEnd: 2004 });
  });

  it("stops at the piece boundary", () => {
    expect(quoteFileSpan(spans, 8, 12)).toEqual({ charStart: 1008, charEnd: 1010 });
  });
});

describe("fileSpanToUnit", () => {
  const spans = [
    { charStart: 1000, charEnd: 1010 },
    { charStart: 2000, charEnd: 2010 },
  ];

  it("inverts quoteFileSpan for a quote in the second span", () => {
    const placed = quoteFileSpan(spans, 12, 15)!;
    expect(fileSpanToUnit(spans, placed.charStart, placed.charEnd)).toEqual({ start: 12, end: 15 });
  });

  it("returns null for a span outside the unit, where the old subtraction gave the wrong words", () => {
    expect(fileSpanToUnit(spans, 1500, 1505)).toBeNull();
    expect(fileSpanToUnit(spans, 1008, 2002)).toBeNull();
  });
});
