import { describe, expect, it } from "vitest";
import type { StyleProfile } from "@posthumous/memory";
import { capFillers, cutFiller, fillerGate, ownFillerRate, stableUnit } from "../../src/filler-cap";
import { composeStyle } from "../../src/style";
import type { StyledLine, VerifiedProposition } from "../../src/types";
import { fakeRouter } from "./fake-router";
import { SEG } from "./pack";

const sha = "ab".repeat(32);

function profile(fillers: Array<{ text: string; count: number }>, sampleWords = 1000): StyleProfile {
  return {
    locale: "en-AU",
    relationshipScope: null,
    sampleWords,
    sampleSegments: 10,
    signaturePhrases: [],
    fillers: fillers.map((item) => ({ ...item, evidenceSegmentIds: [SEG] })),
    discourseMarkers: [],
    addressTerms: [],
    selfReference: [{ text: "I", count: 8, evidenceSegmentIds: [SEG] }],
    sentenceLength: { meanWords: 10, p50Words: 9, p90Words: 16 },
    contractionRate: 0.2,
    questionRate: 0.05,
    exclamationRate: 0,
    speech: null,
    codeSwitching: null,
    fidelity: "MEDIUM",
    evidenceManifestSha256: sha,
  };
}

function prop(id: string, quote: string): VerifiedProposition {
  return {
    id,
    text: quote,
    kind: "DIRECT",
    claimIds: [],
    directQuote: true,
    evidence: [{ unitId: `u-${id}`, segmentId: SEG, assetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", version: 1, charStart: 0, charEnd: quote.length, quote }],
  };
}

function styled(id: string, text: string): StyledLine {
  return { id, text, styled: true, driftReasons: [] };
}

const ALWAYS = profile([{ text: "well", count: 900 }], 1000); // rate 90 per 100 words, so the gate always passes
const NEVER = profile([]); // no fillers listed, so the gate never passes

describe("filler cap", () => {
  it("removes a filler without touching a verbatim quote", () => {
    const quote = `Nobody said "well, that is that" to me.`;
    const props = [prop("p1", "I arrived in Melbourne."), prop("p2", quote)];
    const lines = [styled("p1", "I arrived in Melbourne."), styled("p2", `Well, ${quote}`)];
    const out = capFillers({ lines, props, templates: ["I arrived in Melbourne.", quote], profile: NEVER, turnId: "turn-a" });
    expect(out[1]?.text).toBe(quote);
    expect(out[1]?.text.includes(quote)).toBe(true);
    expect(out[1]?.styled).toBe(true);
  });

  it("drops the styled line back to the template when the cut would break the grammar", () => {
    const quote = "The roof is new.";
    const lines = [styled("p1", "I arrived."), styled("p2", "The roof is new as well.")];
    const props = [prop("p1", "I arrived."), prop("p2", quote)];
    const out = capFillers({ lines, props, templates: ["I arrived.", quote], profile: NEVER, turnId: "turn-b" });
    expect(out[1]).toEqual({ id: "p2", text: quote, styled: false, driftReasons: ["filler_cap"] });
  });

  it("keeps at most one filler per turn, the first one in line order", () => {
    const props = [prop("p1", "I arrived in Melbourne."), prop("p2", "I stayed a year."), prop("p3", "I left in 1980.")];
    const lines = [styled("p1", "I arrived in Melbourne."), styled("p2", "Well, I stayed a year."), styled("p3", "Well, I left in 1980.")];
    const out = capFillers({ lines, props, templates: props.map((item) => item.text), profile: ALWAYS, turnId: "turn-c" });
    const uses = out.reduce((sum, line) => sum + (line.text.match(/\bwell\b/giu)?.length ?? 0), 0);
    expect(uses).toBe(1);
    expect(out[1]?.text).toBe("Well, I stayed a year.");
    expect(out[2]?.text).toBe("I left in 1980.");
  });

  it("gives the same decision for the same turn id", () => {
    const props = [prop("p1", "I arrived in Melbourne."), prop("p2", "I stayed a year.")];
    const lines = [styled("p1", "I arrived in Melbourne."), styled("p2", "I stayed a year, you know.")];
    const run = () => capFillers({ lines, props, templates: props.map((item) => item.text), profile: profile([{ text: "you know", count: 7 }]), turnId: "turn-same" });
    expect(run()).toEqual(run());
    expect(fillerGate("turn-same", 0.7, 40)).toBe(fillerGate("turn-same", 0.7, 40));
    expect(stableUnit("filler-cap:turn-same")).toBe(stableUnit("filler-cap:turn-same"));
  });

  it("tracks the subject's own rate over 1,000 turns", () => {
    const rate = ownFillerRate(profile([{ text: "well", count: 7 }]), "well");
    expect(rate).toBeCloseTo(0.7, 10);
    const filler = profile([{ text: "well", count: 7 }]);
    const body = Array.from({ length: 39 }, (_, index) => `word${index}`).join(" ");
    const quote = "The garden was quiet.";
    let kept = 0;
    for (let turn = 0; turn < 1000; turn++) {
      const out = capFillers({
        lines: [styled("p1", `Well, ${body}`)],
        props: [prop("p1", quote)],
        templates: [quote],
        profile: filler,
        turnId: `turn-${turn}`,
      });
      if (out[0]?.text.startsWith("Well,")) kept += 1;
    }
    const expected = Math.min(1, (rate * 40) / 100);
    expect(Math.abs(kept / 1000 - expected)).toBeLessThanOrEqual(0.05);
  });

  it("adds no filler when the profile lists none", () => {
    const props = [prop("p1", "I arrived in Melbourne."), prop("p2", "I stayed a year.")];
    const lines = [styled("p1", "I arrived in Melbourne."), styled("p2", "Well, I stayed a year.")];
    for (let turn = 0; turn < 50; turn++) {
      const out = capFillers({ lines, props, templates: props.map((item) => item.text), profile: NEVER, turnId: `none-${turn}` });
      expect(out.every((line) => !/\bwell\b/iu.test(line.text))).toBe(true);
    }
    expect(ownFillerRate(NEVER, "well")).toBe(0);
  });

  it("cuts commas and spacing cleanly", () => {
    expect(cutFiller("Well, I stayed.", 0, 4)).toBe("I stayed.");
    expect(cutFiller("I remember, you know, the garden.", 12, 20)).toBe("I remember, the garden.");
    expect(cutFiller("I think you know it was fine.", 8, 16)).toBe("I think it was fine.");
    expect(cutFiller("It was fine, you know.", 13, 21)).toBe("It was fine.");
    expect(cutFiller("It was fine as well.", 15, 19)).toBeNull();
  });

  it("applies the cap through composeStyle and records the turn id", async () => {
    const quote = "I arrived in Melbourne.";
    const props = [prop("p1", quote), prop("p2", "I stayed a year.")];
    const router = fakeRouter([{ lines: [{ id: "p2", text: "Well, I stayed a year." }] }]);
    const result = await composeStyle(router, props, { profile: NEVER, listenerScope: null, locale: "en" }, { turnId: "turn-compose" });
    expect(result.lines[1]?.text).toBe("I stayed a year.");
    expect(result.lines[1]?.styled).toBe(true);
  });
});
