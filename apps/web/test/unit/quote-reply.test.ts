import { describe, expect, it } from "vitest";
import { quoteReplyDraft, quoteReplyForComposer, quoteReplyMayReplace } from "../../src/lib/talk/quote-reply";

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

describe("quoteReplyForComposer", () => {
  it("leaves a blank line after a short quote so the follow-up can be typed", () => {
    expect(quoteReplyForComposer([{ text: "She planted the lemon tree in 1995." }], "NONE")).toEqual({
      text: "> She planted the lemon tree in 1995.\n\n",
      cut: false,
    });
  });

  it("cuts a long quote to the composer limit and says it was cut", () => {
    const result = quoteReplyForComposer([{ text: "A".repeat(600) }], "NONE");
    expect(result?.cut).toBe(true);
    expect(result?.text).toHaveLength(500);
    expect(result?.text.startsWith("> ")).toBe(true);
  });

  it("does not offer crisis wording for the composer", () => {
    expect(quoteReplyForComposer([{ text: "If you are not safe, get help now." }], "CRISIS")).toBeNull();
  });
});

describe("quoteReplyMayReplace", () => {
  it("keeps a follow-up the listener already typed", () => {
    expect(quoteReplyMayReplace("And where did she plant it?")).toBe(false);
  });

  it("lets a quote fill an empty composer", () => {
    expect(quoteReplyMayReplace("")).toBe(true);
    expect(quoteReplyMayReplace("   ")).toBe(true);
  });
});
