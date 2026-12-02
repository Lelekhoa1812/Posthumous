import { describe, expect, it } from "vitest";
import { buildStyleProfile } from "../../src/idiolect/build";
import { extractAddressTerms, extractSelfReference } from "../../src/idiolect/vocative";
import type { StyleSegment } from "../../src/idiolect/types";

const KIN_AND_DEIXIS = ["con", "mẹ", "ba", "má", "ông", "bà", "anh", "chị", "em", "cháu", "này", "đó", "kia"];

function seg(n: number, text: string, language: StyleSegment["language"]): StyleSegment {
  return { id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`, text, language };
}

describe("address terms need a vocative position (P3-4)", () => {
  it("does not read a subject or kin noun at the start of a plain clause as an address", () => {
    expect(extractAddressTerms("Con gái tôi sinh năm 1948.", "vi")).toEqual([]);
    expect(extractAddressTerms("Mẹ sinh khi nào.", "vi")).toEqual([]);
    expect(extractAddressTerms("em viết thư cho tôi.", "vi")).toEqual([]);
    expect(extractAddressTerms("Ông và bà ở Huế với anh chị em.", "vi")).toEqual([]);
  });

  it("reads real vocatives: a kin term before ơi, or a short comma-set clause", () => {
    expect(extractAddressTerms("Con ơi, mẹ nhớ con lắm.", "vi")).toContain("con");
    expect(extractAddressTerms("Chị Bích, tôi không về Huế năm 2004.", "vi")).toContain("chị");
    expect(extractAddressTerms("Mẹ ơi, con nhớ mẹ quá.", "vi")).toContain("mẹ");
    expect(extractAddressTerms("Anyway, love, I'll write again soon.", "en")).toContain("love");
  });

  it("never counts a demonstrative as an address or filler", () => {
    const profile = buildStyleProfile(
      [seg(1, "Thư này là tư liệu giả. Ngày này tôi về Huế. Ngày đó trời mưa.", "vi")],
      { locale: "vi-VN", relationshipScope: null },
    );
    expect(profile.fillers.map((f) => f.text)).not.toContain("này");
    expect(profile.fillers.map((f) => f.text)).not.toContain("đó");
    expect(profile.addressTerms.map((f) => f.text)).not.toContain("này");
  });
});

describe("fillers and discourse particles (P3-4)", () => {
  it("never counts kin nouns, pronouns or demonstratives as fillers", () => {
    const text = "Con gái tôi sinh năm 1948. Mẹ nhớ con lắm, anh chị em đều ở Huế. Ông bà này kia đó đều khỏe, cháu ba má cũng vậy.";
    const profile = buildStyleProfile([seg(2, text, "vi"), seg(3, text, "vi")], { locale: "vi-VN", relationshipScope: null });
    const fillers = profile.fillers.map((f) => f.text);
    for (const word of KIN_AND_DEIXIS.filter((w) => w !== "đó")) expect(fillers).not.toContain(word);
  });

  it("counts real Vietnamese particles and fillers, and sentence-final đó only", () => {
    const text = "À, ừ, ờ, ừm, mà thôi nhé. Nói chung thì vậy đó. Thật ra tôi không biết nha hen. Tôi nhớ đó. Ngày đó trời mưa.";
    const profile = buildStyleProfile([seg(4, text, "vi")], { locale: "vi-VN", relationshipScope: null });
    const fillers = new Map(profile.fillers.map((f) => [f.text, f.count]));
    for (const phrase of ["à", "ừ", "ờ", "ừm", "nói chung", "thật ra", "nhé", "nha", "hen", "vậy đó"]) {
      expect(fillers.has(phrase), phrase).toBe(true);
    }
    expect(fillers.get("đó")).toBe(1);
  });

  it("counts English fillers including sort of and kind of as phrases", () => {
    const profile = buildStyleProfile(
      [seg(5, "Well, you know, I mean, uh, um, it was sort of, kind of a big thing.", "en")],
      { locale: "en-AU", relationshipScope: null },
    );
    const fillers = profile.fillers.map((f) => f.text);
    for (const phrase of ["well", "you know", "i mean", "uh", "um", "sort of", "kind of"]) {
      expect(fillers).toContain(phrase);
    }
  });

  it("records typical openers and closers as discourse markers", () => {
    const profile = buildStyleProfile(
      [seg(6, "Hồi đó tôi còn trẻ, nhé. Ngày xưa ở Huế trời đẹp lắm, nha.", "vi")],
      { locale: "vi-VN", relationshipScope: null },
    );
    const markers = profile.discourseMarkers.map((f) => f.text);
    expect(markers).toContain("hồi đó");
    expect(markers).toContain("ngày xưa");
    expect(markers).toContain("nhé");
  });
});

describe("self-reference (first-person narrative markers)", () => {
  it("records the subject's own self-reference, not an address", () => {
    expect(extractSelfReference("Mẹ sinh khi nào.", "vi")).toContain("mẹ");
    expect(extractSelfReference("Tôi về Huế năm 2004.", "vi")).toContain("tôi");
  });
});

describe("signature phrases need 5 uses across 3 segments and content words (P3-11)", () => {
  it("drops a phrase used in only four segments", () => {
    const line = "the garden by the river was quiet";
    const four = [1, 2, 3, 4].map((n) => seg(100 + n, line, "en"));
    const profile = buildStyleProfile(four, { locale: "en-AU", relationshipScope: null, minCount: 1 });
    expect(profile.signaturePhrases.some((p) => p.text.includes("garden"))).toBe(false);
  });

  it("keeps a phrase used five times across three segments", () => {
    const line = "the garden by the river was quiet";
    const five = [1, 2, 3, 4, 5].map((n) => seg(200 + n, line, "en"));
    const profile = buildStyleProfile(five, { locale: "en-AU", relationshipScope: null, minCount: 1 });
    expect(profile.signaturePhrases.some((p) => p.text.includes("garden"))).toBe(true);
  });

  it("never lists a pure function-word n-gram", () => {
    const line = "in the of the to the and it was you know mind you";
    const many = [1, 2, 3, 4, 5, 6].map((n) => seg(300 + n, line, "en"));
    const profile = buildStyleProfile(many, { locale: "en-AU", relationshipScope: null, minCount: 1 });
    for (const phrase of profile.signaturePhrases) {
      expect(phrase.text.split(" ").every((w) => ["in", "the", "of", "to", "and", "it", "was", "you", "know", "mind"].includes(w))).toBe(false);
    }
  });
});
