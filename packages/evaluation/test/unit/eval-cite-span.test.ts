import { describe, expect, it } from "vitest";
import { quoteFileSpan } from "../../src/eval/adapter-live";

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
