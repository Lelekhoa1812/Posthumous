import { describe, expect, it } from "vitest";
import type { StyleProfile } from "@posthumous/memory";
import { composeStyle, driftReasons, speakable, templateLine } from "../../src/style";
import type { VerifiedProposition } from "../../src/types";
import { fakeRouter } from "./fake-router";
import { SEG } from "./pack";

const sha = "ab".repeat(32);

function profile(overrides: Partial<StyleProfile> = {}): StyleProfile {
  return {
    locale: "en-AU",
    relationshipScope: null,
    sampleWords: 80,
    sampleSegments: 4,
    signaturePhrases: [{ text: "you know", count: 3, evidenceSegmentIds: [SEG] }],
    fillers: [{ text: "well", count: 2, evidenceSegmentIds: [SEG] }],
    discourseMarkers: [],
    addressTerms: [{ text: "Bích", count: 4, evidenceSegmentIds: [SEG] }],
    selfReference: [{ text: "I", count: 8, evidenceSegmentIds: [SEG] }],
    sentenceLength: { meanWords: 10, p50Words: 9, p90Words: 16 },
    contractionRate: 0.2,
    questionRate: 0.05,
    exclamationRate: 0,
    speech: null,
    codeSwitching: null,
    fidelity: "MEDIUM",
    evidenceManifestSha256: sha,
    ...overrides,
  };
}

function proposition(text: string, quote = text): VerifiedProposition {
  return {
    id: "p1",
    text,
    kind: "DIRECT",
    claimIds: [],
    directQuote: true,
    evidence: [{ unitId: "u", segmentId: SEG, assetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", version: 1, charStart: 0, charEnd: quote.length, quote }],
  };
}

describe("style", () => {
  it("puts an address term on the first sentence only when the scope matches", () => {
    const prop = proposition("I arrived in Melbourne on 14 February 1979.");
    const open = templateLine(prop, { profile: profile(), listenerScope: null, locale: "en", viewerRelation: "sister" }, { address: true, filler: false, signature: false });
    expect(open.startsWith("Bích, ")).toBe(true);
    const scoped = profile({ relationshipScope: "11111111-1111-4111-8111-111111111111" });
    const blocked = templateLine(prop, { profile: scoped, listenerScope: null, locale: "en", viewerRelation: "sister" }, { address: true, filler: false, signature: false });
    expect(blocked.startsWith("Bích")).toBe(false);
    const allowed = templateLine(prop, { profile: scoped, listenerScope: scoped.relationshipScope, locale: "en", viewerRelation: "sister" }, { address: true, filler: false, signature: false });
    expect(allowed.startsWith("Bích, ")).toBe(true);
  });

  it("flags English drift and keeps the template when the model adds a feeling", async () => {
    const prop = proposition("I arrived in Melbourne on 14 February 1979.");
    const drifted = "I arrived in Sydney on 15 March 1980, and I am proud of you.";
    const reasons = driftReasons(drifted, prop, profile());
    expect(reasons.some((reason) => reason.startsWith("number:"))).toBe(true);
    expect(reasons.some((reason) => reason.startsWith("name:"))).toBe(true);
    expect(reasons.some((reason) => reason.startsWith("feeling:"))).toBe(true);
    const second = { ...proposition("I am staying in Footscray."), id: "p2" };
    const result = await composeStyle(fakeRouter([{ lines: [{ id: "p2", text: "I am proud of you in Sydney." }] }]), [prop, second], { profile: profile(), listenerScope: null, locale: "en", viewerRelation: "sister" });
    expect(result.lines[0]?.text.startsWith("Bích,")).toBe(true);
    expect(result.lines[1]?.styled).toBe(false);
    expect(result.lines[1]?.text).toContain("Footscray");
    expect(result.lines[1]?.driftReasons.length).toBeGreaterThan(0);
  });

  it("flags Vietnamese drift on a new date, place, and negation", () => {
    const text = "Tháng 7 năm 2006 tôi về Huế.";
    const prop = proposition(text);
    const moved = driftReasons("Tháng 8 năm 2007 tôi về Hà Nội.", prop, null);
    expect(moved.some((reason) => reason.includes("8") || reason.includes("2007"))).toBe(true);
    expect(moved.some((reason) => reason.startsWith("name:"))).toBe(true);
    const flipped = driftReasons("Tháng 7 năm 2006 tôi không về Huế.", prop, null);
    expect(flipped).toContain("negation");
  });

  it("names the teller and keeps the quote once", () => {
    const quote = "My note says you were born in 1949.";
    const prop = proposition(quote);
    prop.kind = "CORROBORATED";
    const line = templateLine(prop, {
      profile: profile(),
      listenerScope: null,
      locale: "en",
      sources: new Map([["u", { relation: "cousin", title: "Birth year letter", sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: false }]]),
    }, { address: false, filler: false, signature: true });
    expect(line).toBe(`In "Birth year letter", a cousin wrote: "${quote}"`);
    expect(line.split(quote)).toHaveLength(2);
  });

  it("does not repeat a quote when the vocative lowers its first letter", () => {
    const quote = `The department wrote that the roof is "almost new".`;
    const prop = proposition(quote);
    const line = templateLine(prop, { profile: profile(), listenerScope: null, locale: "en", viewerRelation: "sister" }, { address: true, filler: false, signature: false });
    expect(line).toBe(`Bích, The department wrote that the roof is "almost new".`);
    expect(speakable(line, prop)).toBe(line);
  });

  it("adds a signature after the quote, not inside it", () => {
    const quote = "I arrived in Melbourne on 14 February 1979.";
    const eligible = profile({
      sampleWords: 40,
      signaturePhrases: [{ text: "you know", count: 5, evidenceSegmentIds: [SEG, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbd"] }],
    });
    const line = templateLine(proposition(quote), { profile: eligible, listenerScope: null, locale: "en" }, { address: false, filler: false, signature: true });
    expect(line).toBe(`${quote} you know.`);
    expect(line.split(quote)).toHaveLength(2);
  });

  it("keeps the template when the style model returns prose", async () => {
    const prop = proposition("I arrived in Melbourne on 14 February 1979.");
    const result = await composeStyle(fakeRouter(["Sure, here is a nicer sentence."]), [prop, proposition("I am staying in Footscray.")], {
      profile: profile(),
      listenerScope: null,
      locale: "en",
    });
    expect(result.lines.every((line) => line.styled === false)).toBe(true);
    expect(result.lines[0]?.text).toContain("14 February 1979");
  });
});
