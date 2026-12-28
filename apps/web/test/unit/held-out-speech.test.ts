import { describe, expect, it } from "vitest";
import { reasonText } from "@/lib/i18n/messages";

describe("held-out speech copy", () => {
  it("states the real held-out minimums, not the old twenty-second line", () => {
    const en = reasonText("en-AU", "held_out_short");
    const vi = reasonText("vi-VN", "held_out_short");
    expect(en).not.toMatch(/twenty seconds/i);
    expect(vi).not.toMatch(/hai mươi giây/i);
    expect(en).toMatch(/one and a quarter minutes/i);
    expect(en).toMatch(/three and a half minutes/i);
    expect(vi).toMatch(/một phút mười lăm/i);
    expect(vi).toMatch(/ba phút rưỡi/i);
  });
});
