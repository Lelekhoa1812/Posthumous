import { describe, expect, it } from "vitest";
import { isSendKey } from "../../src/lib/talk/send-key";

describe("Enter in the message box", () => {
  const enter = { key: "Enter", shiftKey: false, keyCode: 13, nativeEvent: { isComposing: false } };

  it("sends a finished message", () => {
    expect(isSendKey(enter)).toBe(true);
  });

  it("keeps a new line on Shift+Enter", () => {
    expect(isSendKey({ ...enter, shiftKey: true })).toBe(false);
  });

  it("does not send a half-typed word while an input method is composing", () => {
    expect(isSendKey({ ...enter, nativeEvent: { isComposing: true } })).toBe(false);
    expect(isSendKey({ ...enter, keyCode: 229 })).toBe(false);
  });
});
