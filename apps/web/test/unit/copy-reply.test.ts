import { describe, expect, it } from "vitest";
import { copyReplyText } from "../../src/lib/talk/copy-reply";

describe("copyReplyText", () => {
  it("joins the answered reply lines for the clipboard", () => {
    expect(
      copyReplyText(
        [{ text: "She planted the lemon tree in 1995." }, { text: "The stories do not say more about this." }],
        "NONE",
      ),
    ).toBe("She planted the lemon tree in 1995.\n\nThe stories do not say more about this.");
  });

  it("does not offer crisis wording for copy", () => {
    expect(copyReplyText([{ text: "If you are not safe, get help now." }], "CRISIS")).toBeNull();
  });

  it("returns null when there is nothing to copy", () => {
    expect(copyReplyText([], "NONE")).toBeNull();
    expect(copyReplyText([{ text: "   " }], "NONE")).toBeNull();
  });

  it("puts the AI label above the copied reply", () => {
    expect(
      copyReplyText(
        [{ text: "She planted the lemon tree in 1995." }],
        "NONE",
        "AI-generated replies, made from their stories",
      ),
    ).toBe("AI-generated replies, made from their stories\n\nShe planted the lemon tree in 1995.");
  });
});
