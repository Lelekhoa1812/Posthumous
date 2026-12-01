import { describe, expect, it } from "vitest";
import { ROUND_TRIP_PROBES, VI_TONE_CARRIER_PROBES } from "../../src/metrics/index";
import { spokenProbeLanguages, toProbeLanguage } from "../../src/spoken";

describe("spoken probe languages", () => {
  it("maps locale and transcript tags", () => {
    expect(toProbeLanguage("en-AU")).toBe("en");
    expect(toProbeLanguage("vi_VN")).toBe("vi");
    expect(toProbeLanguage("vie")).toBe("vi");
    expect(toProbeLanguage("fr")).toBeNull();
    expect(toProbeLanguage(null)).toBeNull();
  });

  it("keeps an English-only person off Vietnamese probes", () => {
    expect(
      spokenProbeLanguages({
        subjectLocale: "en",
        transcriptLanguages: ["en", "eng", null],
        keeperLanguages: null,
      }),
    ).toEqual(["en"]);
    expect(
      spokenProbeLanguages({
        subjectLocale: "en-AU",
        transcriptLanguages: ["english"],
        keeperLanguages: ["en"],
      }),
    ).toEqual(["en"]);
  });

  it("unions locale, transcripts and a real keeper list", () => {
    expect(
      spokenProbeLanguages({
        subjectLocale: "vi-VN",
        transcriptLanguages: ["en"],
        keeperLanguages: ["vi"],
      }),
    ).toEqual(["en", "vi"]);
  });

  it("does not treat a both choice as a keeper list", () => {
    expect(
      spokenProbeLanguages({
        subjectLocale: "en",
        transcriptLanguages: ["en"],
        keeperLanguages: null,
      }),
    ).toEqual(["en"]);
  });

  it("puts the six tone carriers inside the Vietnamese probe set", () => {
    for (const line of VI_TONE_CARRIER_PROBES.slice(0, 6)) {
      expect(ROUND_TRIP_PROBES.vi).toContain(line);
    }
  });
});
