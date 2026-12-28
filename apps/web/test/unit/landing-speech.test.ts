import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { landingCopy } from "@/lib/i18n/landing";

const cut = readFileSync(new URL("../../../../packages/voice/src/cut.ts", import.meta.url), "utf8");

function exportedMs(name: string): number {
  const match = cut.match(new RegExp(`export const ${name} = ([0-9_]+);`));
  if (!match?.[1]) throw new Error(`${name} missing`);
  return Number(match[1].replaceAll("_", ""));
}

describe("landing speech requirement", () => {
  it("states the English and Vietnamese clone minimums, not the old thirty-second line", () => {
    const englishMs = exportedMs("CUT_MIN_MS") + exportedMs("HELD_OUT_MIN_MS");
    const vietnameseMs = exportedMs("CUT_MIN_MS") + exportedMs("HELD_OUT_MIN_MS_VI");
    expect(englishMs).toBe(137_000);
    expect(vietnameseMs).toBe(260_000);

    const enCopy = landingCopy("en-AU");
    const viCopy = landingCopy("vi-VN");
    const en = `${enCopy.heroFact}\n${enCopy.closeBody}`;
    const vi = `${viCopy.heroFact}\n${viCopy.closeBody}`;
    expect(en).toContain("two and a half minutes");
    expect(en).toContain("four and a half minutes");
    expect(vi).toContain("hai phút rưỡi");
    expect(vi).toContain("bốn phút rưỡi");
    expect(`${en}\n${vi}`).not.toMatch(/thirty seconds|ninety seconds|ba mươi giây|chín mươi giây/i);
    expect(`${enCopy.how1Body}\n${enCopy.closeBody}\n${viCopy.how1Body}\n${viCopy.closeBody}`).not.toMatch(
      /still with you|còn bên bạn|voicemail is enough|tin nhắn thoại là đủ/i,
    );
  });
});
