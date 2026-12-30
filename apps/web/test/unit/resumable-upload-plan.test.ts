import { describe, expect, it } from "vitest";
import { kindForMime, missingParts, partRange, resumeKey } from "../../src/components/uploads/upload-plan";
import { uploadStateLabel, uploadsCopy } from "../../src/lib/i18n/uploads";

const MIB = 1024 * 1024;

describe("resumable upload plan (client)", () => {
  const expected = 2 * 8 * MIB + 5;

  it("ranges parts so the last one carries the remainder", () => {
    expect(partRange(expected, 8 * MIB, 1)).toEqual({ start: 0, end: 8 * MIB });
    expect(partRange(expected, 8 * MIB, 3)).toEqual({ start: 16 * MIB, end: 16 * MIB + 5 });
  });

  it("asks for every part when the server holds nothing", () => {
    expect(missingParts(expected, 8 * MIB, [])).toEqual([1, 2, 3]);
  });

  it("skips parts the server already holds at the exact size, and resends a short or wrong-size part", () => {
    expect(
      missingParts(expected, 8 * MIB, [
        { partNumber: 1, size: 8 * MIB },
        { partNumber: 2, size: 1024 },
      ]),
    ).toEqual([2, 3]);
    expect(missingParts(expected, 8 * MIB, [{ partNumber: 1, size: 8 * MIB }, { partNumber: 2, size: 8 * MIB }, { partNumber: 3, size: 5 }])).toEqual([]);
  });

  it("classifies files for the asset kind the server expects", () => {
    expect(kindForMime("audio/mp4")).toBe("AUDIO");
    expect(kindForMime("VIDEO/mp4")).toBe("VIDEO");
    expect(kindForMime("application/pdf")).toBe("DOCUMENT");
    expect(kindForMime("application/x-unknown")).toBe("OTHER");
  });

  it("builds a resume key with no characters that break an idempotency key or a URL", () => {
    const key = resumeKey("00000000-0000-4000-8000-000000000001", { name: "Mẹ & con.m4a", size: 10, lastModified: 5 });
    expect(key).toMatch(/^ph-upload:/);
    expect(key.split(":").length).toBe(5);
  });
});

describe("upload copy", () => {
  it("has Vietnamese strings for every key, with no empty values", () => {
    const en = uploadsCopy("en-AU");
    const vi = uploadsCopy("vi-VN");
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      if (typeof en[key] === "string") expect(vi[key], key).toBeTruthy();
    }
    expect(vi.progress(1, 3)).toContain("1");
    expect(vi.states.QUARANTINED).not.toBe(en.states.QUARANTINED);
  });

  it("falls back to a neutral label for a state it does not know", () => {
    expect(uploadStateLabel(uploadsCopy("en-AU"), "SOMETHING_NEW")).toBe("Processing");
    expect(uploadStateLabel(uploadsCopy("en-AU"), "QUARANTINED")).toBe("Being checked");
  });
});
