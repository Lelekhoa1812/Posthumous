import { describe, expect, it } from "vitest";
import { planAnswer } from "../../src/plan";
import { applyEntailment, entailParaphrases, verifyPlan } from "../../src/verify";
import type { StyleProfile } from "@posthumous/memory";
import { composeStyle } from "../../src/style";
import { fakeRouter } from "./fake-router";
import { pack, prop, unit } from "./pack";

const quote = "I arrived in Melbourne on 14 February 1979.";

describe("model failures fall closed", () => {
  it("returns no plan when the planner text is not the schema", async () => {
    const attempt = await planAnswer(fakeRouter(["Here is a warm story about Melbourne."]), {
      question: "When did she arrive?",
      pack: pack([unit({ unitId: "arrival", text: quote })]),
    });
    expect(attempt.plan).toBeNull();
    expect(attempt.provider).toBe("fake");
  });

  it("drops a paraphrase when entailment does not parse", async () => {
    const evidence = pack([unit({ unitId: "arrival", text: quote })]);
    const plan = verifyPlan(
      {
        outcome: "ANSWER",
        clipUnitId: null,
        propositions: [prop({ text: "I arrived in Melbourne in February 1979.", directQuote: false, support: [{ unitId: "arrival", quote }] })],
      },
      evidence,
    );
    expect(plan.propositions).toHaveLength(1);
    expect(plan.checks[0]?.needsEntailment).toBe(true);
    const entail = await entailParaphrases(fakeRouter(["not json"]), plan.propositions, evidence);
    expect(entail.entailedIds).toBeNull();
    const applied = applyEntailment(plan.propositions, plan.checks, entail.entailedIds);
    expect(applied.propositions).toHaveLength(0);
    expect(applied.checks[0]?.failures).toEqual(["ENTAILMENT_UNAVAILABLE"]);
  });

  it("keeps the template when style composition throws", async () => {
    const verified = verifyPlan(
      { outcome: "ANSWER", clipUnitId: null, propositions: [prop({ text: quote, support: [{ unitId: "arrival", quote }] }), prop({ id: "p2", text: quote, support: [{ unitId: "arrival", quote }] })] },
      pack([unit({ unitId: "arrival", text: quote })]),
    );
    const profile: StyleProfile = {
      locale: "en-AU",
      relationshipScope: null,
      sampleWords: 40,
      sampleSegments: 2,
      signaturePhrases: [],
      fillers: [],
      discourseMarkers: [],
      addressTerms: [],
      selfReference: [],
      sentenceLength: { meanWords: 8, p50Words: 8, p90Words: 12 },
      contractionRate: null,
      questionRate: null,
      exclamationRate: null,
      speech: null,
      codeSwitching: null,
      fidelity: "LOW",
      evidenceManifestSha256: "cd".repeat(32),
    };
    const styled = await composeStyle(fakeRouter([new Error("down")]), verified.propositions, { profile, listenerScope: null, locale: "en" });
    expect(styled.lines.map((line) => line.text).join(" ")).toContain(quote);
    expect(styled.provider).toBeNull();
  });
});
