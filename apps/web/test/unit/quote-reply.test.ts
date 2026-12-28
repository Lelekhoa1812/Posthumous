import { describe, expect, it } from "vitest";
import { quoteReplyDraft } from "../../src/lib/talk/quote-reply";

describe("quoteReplyDraft", () => {
  it("puts the answered reply into the composer as a quote the listener can edit", () => {
    expect(
      quoteReplyDraft(
        [{ text: "She planted the lemon tree in 1995." }, { text: "The stories do not say more about this." }],
        "NONE",
      ),
    ).toBe("> She planted the lemon tree in 1995.\n>\n> The stories do not say more about this.");
  });

  it("does not offer crisis wording for quote", () => {
    expect(quoteReplyDraft([{ text: "If you are not safe, get help now." }], "CRISIS")).toBeNull();
  });

  it("returns null when there is nothing to quote", () => {
    expect(quoteReplyDraft([], "NONE")).toBeNull();
    expect(quoteReplyDraft([{ text: "   " }], "NONE")).toBeNull();
  });
});
