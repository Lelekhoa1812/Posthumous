import { describe, expect, it } from "vitest";
import { splitCitedExcerpt } from "../../src/lib/talk/cited-excerpt";

describe("splitCitedExcerpt", () => {
  it("splits the window around the cited span", () => {
    expect(splitCitedExcerpt("Before THE CITED SPAN after.", "THE CITED SPAN")).toEqual({
      before: "Before ",
      cited: "THE CITED SPAN",
      after: " after.",
    });
  });

  it("returns null when the cited span is missing from the window", () => {
    expect(splitCitedExcerpt("Before and after.", "THE CITED SPAN")).toBeNull();
  });

  it("does not mark a cited span that appears twice in the window", () => {
    expect(splitCitedExcerpt("She said yes. Later she said yes.", "yes.")).toBeNull();
  });
});
