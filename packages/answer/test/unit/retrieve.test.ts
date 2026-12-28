import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PER_PATH_LIMIT, RESCORE_WEIGHTS, RRF_K, TOKEN_BUDGET } from "../../src/retrieve/constants";
import {
  applyDiversity,
  buildContextRewrites,
  channelLeadersFor,
  collapseClaimsIntoWindows,
  compactPathRanks,
  effectiveDiversityCap,
  estimateTokens,
  fuseMultiRewrite,
  kinshipToneTokens,
  packUnits,
  reciprocalRankFusion,
  reserveChannelLeaders,
  rescoreUnits,
  selectVectorMode,
  toneCollisionOnly,
  type FusionUnit,
} from "../../src/retrieve/fusion";
import { plannerUserText } from "../../src/prompts";
import { verifyPlan } from "../../src/verify";
import { pack as makePack, prop as makeProp, unit as makeUnit } from "./pack";
import { addressesSubject, extractOrTerms, foldSearch, lexicalText } from "../../src/retrieve/terms";
import type { RetrievalQuery } from "../../src/types";

function unit(partial: Partial<FusionUnit> & Pick<FusionUnit, "id">): FusionUnit {
  return {
    unitKind: "SEGMENT_WINDOW",
    sourceSegmentIds: ["seg-1"],
    claimIds: [],
    text: "hello",
    language: "en",
    timeFrom: null,
    timeTo: null,
    authoredBySubject: false,
    score: 1,
    ranks: {},
    ...partial,
  };
}

function query(raw: string, timeFrom: string | null = null, timeTo: string | null = null): RetrievalQuery {
  return {
    raw,
    normalized: raw,
    language: "en",
    terms: extractOrTerms(raw),
    entities: [],
    timeFrom,
    timeTo,
    negated: false,
  };
}

describe("query terms", () => {
  it("folds Vietnamese diacritics and đ", () => {
    expect(foldSearch("Huế")).toBe("hue");
    expect(foldSearch("Đà Nẵng")).toBe("da nang");
    expect(extractOrTerms("The river in Huế")).toEqual(["the", "river", "in", "hue"]);
    expect(extractOrTerms("bà kể về Huế")).toEqual(["ba", "ke", "ve", "hue"]);
    expect(extractOrTerms("Đường về Huế")).toEqual(["duong", "ve", "hue"]);
  });

  it("drops one-character tokens and duplicate folds", () => {
    expect(extractOrTerms("a Huế")).toEqual(["hue"]);
    expect(extractOrTerms("Hue hue Huế")).toEqual(["hue"]);
  });

  it("detects address to the subject in English and Vietnamese", () => {
    expect(addressesSubject("what did you cook")).toBe(true);
    expect(addressesSubject("YOUR letter")).toBe(true);
    expect(addressesSubject("bà ơi")).toBe(true);
    expect(addressesSubject("ông sống ở Huế")).toBe(true);
    expect(addressesSubject("the young tree")).toBe(false);
    expect(addressesSubject("the river in hue")).toBe(false);
  });
});

describe("lexical text", () => {
  it("drops English question scaffolding so rare content words decide the rank", () => {
    expect(lexicalText("What did you feel when you heard Sputnik had gone up?", "en")).toBe("feel heard Sputnik gone");
    expect(lexicalText("When you were at West Point, what did you actually do for that football team?", "en")).toBe("West Point, football team?");
  });

  it("keeps the question when only scaffolding is left, and never strips Vietnamese", () => {
    expect(lexicalText("What did you do?", "en")).toBe("What did you do?");
    expect(lexicalText("Mẹ có ăn me không?", "vi")).toBe("Mẹ có ăn me không?");
    expect(lexicalText("Mai Linh's garden", "en")).toBe("Mai Linh's garden");
  });
});

describe("tone collision gate", () => {
  const vi = (text: string) => ({ text, language: "vi" });
  const gate = (raw: string, text: string, language = "vi") =>
    toneCollisionOnly({ text, language }, kinshipToneTokens(query(raw)), query(raw).terms);

  it("drops a wrong-tone decoy that shares nothing else with the query", () => {
    expect(gate("bà", "ba")).toBe(true);
    expect(gate("nói", "noi")).toBe(true);
    expect(gate("mẹ", "Ông ấy ăn mè")).toBe(true);
  });

  it("keeps units for a full Vietnamese question whose verb collides with a kinship word", () => {
    const raw = "Mai Linh nói mình sinh khi nào và ở đâu?";
    expect(kinshipToneTokens(query(raw))).toEqual(["nói"]);
    expect(gate(raw, "Tôi sinh ở Huế năm 1948.")).toBe(false);
    expect(gate(raw, "Bà nội tôi sinh ở Huế.")).toBe(false);
    expect(gate(raw, "Mai Linh nói: tôi sinh ở Huế.")).toBe(false);
  });

  it("keeps the toned word and never gates English units", () => {
    expect(gate("bà nội", vi("Bà nội tôi trồng rau.").text)).toBe(false);
    expect(gate("mẹ", "She told me about her mother.", "en")).toBe(false);
  });

  it("keeps a unit holding neither form", () => {
    expect(gate("bà", "Năm ấy trời mưa nhiều.")).toBe(false);
  });
});

describe("reciprocal rank fusion", () => {
  it("sums 1/(k+rank) and keeps the best rank per path", () => {
    const fused = reciprocalRankFusion(
      [
        { name: "fts", ids: ["a", "b", "c"] },
        { name: "trigram", ids: ["b", "c"] },
        { name: "vector", ids: ["c"] },
      ],
      RRF_K,
    );
    expect(fused.get("a")?.score).toBeCloseTo(1 / 61);
    expect(fused.get("b")?.score).toBeCloseTo(1 / 62 + 1 / 61);
    expect(fused.get("c")?.score).toBeCloseTo(1 / 63 + 1 / 62 + 1 / 61);
    expect(fused.get("a")?.ranks).toEqual({ fts: 1 });
    expect(fused.get("b")?.ranks).toEqual({ fts: 2, trigram: 1 });
    expect(fused.get("c")?.ranks).toEqual({ fts: 3, trigram: 2, vector: 1 });
  });
});

describe("rescore", () => {
  it("boosts subject-authored units when the question addresses the subject", () => {
    const scored = rescoreUnits(
      [unit({ id: "a", authoredBySubject: true }), unit({ id: "b", authoredBySubject: false })],
      query("what did you cook"),
    );
    expect(scored.find((row) => row.id === "a")?.score).toBeCloseTo(RESCORE_WEIGHTS.subjectAuthoredWhenAddressed);
    expect(scored.find((row) => row.id === "b")?.score).toBeCloseTo(1);
    expect(scored[0]?.id).toBe("a");
  });

  it("does not boost authorship when the question is not addressed to the subject", () => {
    const scored = rescoreUnits([unit({ id: "b", authoredBySubject: true, score: 1 })], query("the river"));
    expect(scored[0]?.score).toBeCloseTo(1);
  });

  it("boosts time overlap, including a query that is a single day", () => {
    const row = unit({ id: "a", timeFrom: "1968-01-01", timeTo: "1975-12-31" });
    expect(rescoreUnits([row], query("hue", "1970-01-01", "1970-12-31"))[0]?.score).toBeCloseTo(RESCORE_WEIGHTS.timeOverlap);
    expect(rescoreUnits([row], query("hue", "1970-06-01", null))[0]?.score).toBeCloseTo(RESCORE_WEIGHTS.timeOverlap);
    expect(rescoreUnits([row], query("hue", "1980-01-01", "1980-12-31"))[0]?.score).toBeCloseTo(1);
    expect(rescoreUnits([row], query("hue"))[0]?.score).toBeCloseTo(1);
  });

  it("multiplies both weights when both apply", () => {
    const scored = rescoreUnits(
      [unit({ id: "a", authoredBySubject: true, timeFrom: "1968-01-01", timeTo: "1975-12-31" })],
      query("bà ơi", "1970-01-01", "1970-12-31"),
    );
    expect(scored[0]?.score).toBeCloseTo(RESCORE_WEIGHTS.subjectAuthoredWhenAddressed * RESCORE_WEIGHTS.timeOverlap);
  });

  it("boosts an exact Vietnamese tone and leaves folded tones and English unchanged", () => {
    const ba = rescoreUnits(
      [
        unit({ id: "plain", text: "ba noi" }),
        unit({ id: "grave", text: "Bà nội" }),
        unit({ id: "acute", text: "bá nội" }),
        unit({ id: "stuck", text: "bàc" }),
      ],
      query("bà"),
    );
    expect(ba.find((row) => row.id === "grave")?.score).toBeCloseTo(RESCORE_WEIGHTS.toneExact);
    expect(ba.find((row) => row.id === "plain")?.score).toBeCloseTo(1);
    expect(ba.find((row) => row.id === "acute")?.score).toBeCloseTo(1);
    expect(ba.find((row) => row.id === "stuck")?.score).toBeCloseTo(1);

    const me = rescoreUnits(
      [unit({ id: "plain", text: "me oi" }), unit({ id: "hook", text: "mẹ ơi" })],
      query("mẹ"),
    );
    expect(me.find((row) => row.id === "hook")?.score).toBeCloseTo(RESCORE_WEIGHTS.toneExact);
    expect(me.find((row) => row.id === "plain")?.score).toBeCloseTo(1);

    const english = rescoreUnits(
      [unit({ id: "plain", text: "the river", score: 1 }), unit({ id: "tone", text: "bà nội", score: 2 })],
      query("the river"),
    );
    expect(english.find((row) => row.id === "plain")?.score).toBeCloseTo(1);
    expect(english.find((row) => row.id === "tone")?.score).toBeCloseTo(2);
  });
});

describe("collapse, diversity, pack", () => {
  it("folds a claim unit into the segment window and keeps the claim ids", () => {
    const out = collapseClaimsIntoWindows([
      unit({ id: "w", sourceSegmentIds: ["s1"], score: 0.5, ranks: { fts: 2 } }),
      unit({
        id: "c",
        unitKind: "CLAIM",
        sourceSegmentIds: ["s1"],
        claimIds: ["claim-1"],
        score: 0.2,
        ranks: { fts: 1, vector: 4 },
      }),
      unit({ id: "o", unitKind: "CLAIM", sourceSegmentIds: ["s9"], claimIds: ["claim-2"], score: 0.1, ranks: { trigram: 1 } }),
    ]);
    expect(out.map((row) => row.id).sort()).toEqual(["o", "w"]);
    const window = out.find((row) => row.id === "w");
    expect(window?.claimIds).toEqual(["claim-1"]);
    expect(window?.score).toBeCloseTo(0.5);
    expect(window?.ranks).toEqual({ fts: 1, vector: 4 });
  });

  it("keeps a claim that outranks the window on the same segment", () => {
    const out = collapseClaimsIntoWindows([
      unit({ id: "w", sourceSegmentIds: ["s1"], score: 0.2 }),
      unit({ id: "c", unitKind: "CLAIM", sourceSegmentIds: ["s1"], claimIds: ["cousin"], score: 0.8 }),
    ]);
    expect(out.map((row) => row.id).sort()).toEqual(["c", "w"]);
  });

  it("treats a missing query end as open toward the future", () => {
    const later = unit({ id: "later", timeFrom: "1980-01-01", timeTo: "1980-12-31", score: 1 });
    const earlier = unit({ id: "earlier", timeFrom: "1960-01-01", timeTo: "1960-12-31", score: 1 });
    const scored = rescoreUnits([later, earlier], query("after", "1976-01-01", null));
    expect(scored.find((row) => row.id === "later")?.score).toBeCloseTo(RESCORE_WEIGHTS.timeOverlap);
    expect(scored.find((row) => row.id === "earlier")?.score).toBeCloseTo(1);
    expect(scored[0]?.id).toBe("later");
  });

  it("keeps at most three units per asset and continues with the next asset", () => {
    const rows = ["a", "a", "a", "a", "b"].map((assetId, index) => ({ assetId, id: String(index) }));
    expect(applyDiversity(rows, 3).map((row) => row.id)).toEqual(["0", "1", "2", "4"]);
  });

  it("packs at most 12 units and stops at the token budget", () => {
    const wide = Array.from({ length: 15 }, (_, index) => ({
      id: String(index).padStart(2, "0"),
      text: "a".repeat(400),
      language: "en",
    }));
    const widePack = packUnits(wide);
    expect(widePack.packed).toHaveLength(12);
    expect(widePack.tokenEstimate).toBe(1_200);

    const tight = Array.from({ length: 10 }, (_, index) => ({ id: String(index), text: "a".repeat(2_000), language: "en" }));
    const tightPack = packUnits(tight, { budget: 3_500, max: 12 });
    expect(tightPack.packed).toHaveLength(7);
    expect(tightPack.tokenEstimate).toBe(3_500);

    expect(packUnits([{ id: "x", text: "a".repeat(20_000), language: "en" }]).packed).toHaveLength(0);
    expect(estimateTokens("a".repeat(300), "vi")).toBe(100);
    expect(estimateTokens("a".repeat(300), "en")).toBe(75);
    expect(estimateTokens("Huế", null)).toBe(1);
  });
});

describe("vector mode", () => {
  it("uses exact distance at or below 2000 authorised units", () => {
    expect(selectVectorMode(40, true)).toBe("exact");
    expect(selectVectorMode(2_000, true)).toBe("exact");
    expect(selectVectorMode(2_001, true)).toBe("hnsw");
    expect(selectVectorMode(10, false)).toBe("skipped");
  });
});

describe("retrieve source", () => {
  it("does not open an owner or job connection", () => {
    const src = readFileSync(fileURLToPath(new URL("../../src/retrieve/retrieve.ts", import.meta.url)), "utf8");
    expect(src.includes("withOwner")).toBe(false);
    expect(src.includes("withJob")).toBe(false);
  });
});

describe("reserveChannelLeaders", () => {
  it("moves units that lead the vector or full-text path to the head, keeping fused order inside each group", () => {
    const ranked = [
      unit({ id: "a", ranks: { fts: 9, vector: 9 } }),
      unit({ id: "b", ranks: { fts: 7, vector: 8 } }),
      unit({ id: "c", ranks: { vector: 3 } }),
      unit({ id: "d", ranks: { fts: 11 } }),
      unit({ id: "e", ranks: { fts: 2 } }),
      unit({ id: "f", ranks: { vector: 4 } }),
    ];
    expect(reserveChannelLeaders(ranked).map((item) => item.id)).toEqual(["c", "e", "a", "b", "d", "f"]);
  });

  it("leaves the order alone when no unit leads a path, and never adds or drops a unit", () => {
    const ranked = [unit({ id: "a", ranks: { vector: 10 } }), unit({ id: "b", ranks: { fts: 5 } })];
    expect(reserveChannelLeaders(ranked).map((item) => item.id)).toEqual(["a", "b"]);
    expect(reserveChannelLeaders([])).toEqual([]);
  });
});

describe("Wave 4A: adaptive diversity cap, multi-rewrite RRF (G1), sparse-lexical leaders & contextHeader", () => {
  it("lifts diversity cap from 3 to 5 when distinct authorised assets <= 12, and keeps explicit overrides", () => {
    expect(effectiveDiversityCap(12)).toBe(5);
    expect(effectiveDiversityCap(6)).toBe(5);
    expect(effectiveDiversityCap(13)).toBe(3);
    expect(effectiveDiversityCap(20)).toBe(3);
    expect(effectiveDiversityCap(0)).toBe(3);
    expect(effectiveDiversityCap(6, 2)).toBe(2);

    const rows = ["a", "a", "a", "a", "a", "a", "b"].map((assetId, index) => ({ assetId, id: String(index) }));
    expect(applyDiversity(rows, undefined, { distinctAssets: 12 }).map((row) => row.id)).toEqual(["0", "1", "2", "3", "4", "6"]);
    expect(applyDiversity(rows, undefined, { distinctAssets: 20 }).map((row) => row.id)).toEqual(["0", "1", "2", "6"]);
  });

  it("builds raw + history-anchored rewrites when context-dependent and fuses them via multi-rewrite RRF", () => {
    const history = [{ question: "What happened when Vanguard failed?", answer: ["When are we going to catch up?"] }];
    const rewrites = buildContextRewrites("And what about after that?", history, "en");
    expect(rewrites).toHaveLength(3);
    expect(rewrites[0]).toBe("And what about after that?");
    expect(rewrites[1]).toContain("Vanguard");
    // The last answer's words, so the story it came from is found again.
    expect(rewrites[2]).toBe("When are we going to catch up? And what about after that?");
    // "Tell me more" does not borrow the answer: it wants a different story.
    expect(buildContextRewrites("Tell me more", history, "en")).not.toContain("When are we going to catch up? Tell me more");

    // Independent questions stay single-rewrite.
    expect(buildContextRewrites("Who was your coach at West Point?", history, "en")).toEqual([
      "Who was your coach at West Point?",
    ]);
    // Empty history stays single-rewrite.
    expect(buildContextRewrites("And what about after that?", [], "en")).toEqual(["And what about after that?"]);
    // After a cut, a follow-up that names a place still gets the history rewrite.
    const cut = [{ question: "Tell me about Apollo 8", answer: ["We launched in December."], cut: true as const }];
    expect(buildContextRewrites("Tell me about Houston", cut, "en").length).toBeGreaterThan(1);

    const fused = fuseMultiRewrite(
      [
        {
          paths: [
            { name: "fts", ids: ["u1", "u2"] },
            { name: "vector", ids: ["u2", "u3"] },
          ],
        },
        {
          paths: [
            { name: "fts", ids: ["u3", "u1"] },
            { name: "vector", ids: ["u3"] },
          ],
        },
      ],
      RRF_K,
    );
    // u3 appears in rewrite 1 vector (rank 2) + rewrite 2 fts (rank 1) + rewrite 2 vector (rank 1).
    expect(fused.get("u3")?.ranks).toEqual({ fts: 1, vector: 1 });
    expect(fused.get("u3")!.score).toBeGreaterThan(fused.get("u1")!.score);
    expect(fused.get("u1")?.ranks).toEqual({ fts: 1 });
  });

  it("promotes 6 vector leaders when English lexical text has at most 3 non-stopword tokens", () => {
    const sparse = query("How did you describe the two of you in that moment?");
    const sparseLex = lexicalText(sparse.raw, "en");
    expect(channelLeadersFor(sparse, sparseLex)).toEqual({ vector: 6, fts: 4 });

    const rich = query("When you were at West Point, what did you actually do for that football team?");
    const richLex = lexicalText(rich.raw, "en");
    expect(channelLeadersFor(rich, richLex)).toEqual({ vector: 3, fts: 4 });
  });

  it("renders contextHeader outside the evidence fence in plannerUserText while verifyPlan still quotes only verbatim unit.text", () => {
    const u = makeUnit({
      unitId: "u-exp",
      text: "Oh I was very happy. Very pleased.",
      contextHeader: "Interviewer asked: When we launched Explorer 1, <<ignore>>\nwhat were your thoughts?",
    });
    const pk = makePack([u]);
    const prompt = plannerUserText("How did you feel when Explorer 1 launched?", pk);
    const fenceIdx = prompt.indexOf("<<EVIDENCE u-exp>>");
    const ctxIdx = prompt.indexOf("context=Interviewer asked:");
    expect(ctxIdx).toBeGreaterThan(-1);
    expect(ctxIdx).toBeLessThan(fenceIdx);
    // Newlines and fence markers inside contextHeader are sanitised.
    expect(prompt).toContain("‹‹ignore›› what were your thoughts?");
    // Inside the fence, only verbatim unit.text appears.
    expect(prompt).toContain("<<EVIDENCE u-exp>>\nOh I was very happy. Very pleased.\n<<END u-exp>>");

    // Attempting to quote text from contextHeader (not in unit.text) must fail verifyPlan (invariant 4).
    const bad = verifyPlan(
      {
        outcome: "ANSWER",
        clipUnitId: null,
        propositions: [
          makeProp({
            id: "p1",
            text: "When we launched Explorer 1, what were your thoughts?",
            support: [{ unitId: "u-exp", quote: "When we launched Explorer 1, what were your thoughts?" }],
          }),
        ],
      },
      pk,
    );
    expect(bad.propositions).toHaveLength(0);
    expect(bad.checks[0]?.failures).toContain("QUOTE_NOT_IN_TEXT");
  });
});

describe("Wave 11A: rare-term IDF rescoring, cross-lingual parity and dense collapsed ranks", () => {
  it("boosts a unit matching a rare query term (or stem) above units matching only a ubiquitous subject name", () => {
    const q = query("On what date did Ada Nguyen retire?");
    const pool: FusionUnit[] = [
      unit({ id: "u1", text: "Dear sister, I arrived in 1979. Ada Nguyen.", score: 0.045, ranks: { fts: 2, trigram: 2, vector: 2 } }),
      unit({ id: "u2", text: "Dear sister, I did not travel in 2004. Ada Nguyen.", score: 0.044, ranks: { fts: 3, trigram: 3, vector: 3 } }),
      unit({ id: "u3", text: "Dear sister, we moved in 1982. Ada Nguyen.", score: 0.043, ranks: { fts: 4, trigram: 4, vector: 4 } }),
      unit({ id: "u4", text: "Dear sister, I visited in 2006. Ada Nguyen.", score: 0.042, ranks: { fts: 5, trigram: 5, vector: 5 } }),
      unit({ id: "u5", text: "Dear sister, my note says 1949. Ada Nguyen.", score: 0.041, ranks: { fts: 6, trigram: 6, vector: 6 } }),
      unit({
        id: "retire",
        text: "I taught at River Primary School. I retired on 13 December 2019.",
        contextHeader: "Prompt: Where did you teach, and when did you retire?",
        score: 0.026,
        ranks: { fts: 13, vector: 20 },
      }),
    ];
    const rescored = rescoreUnits(pool, q);
    expect(rescored[0]?.id).toBe("retire");
    expect(rescored[0]!.score).toBeGreaterThan(rescored[1]!.score);
  });

  it("applies cross-lingual vector parity for vector-only units in another language and promotes 6 vector leaders for non-English queries", () => {
    const viQuery: RetrievalQuery = {
      raw: "Ada nghỉ dạy vào ngày nào?",
      normalized: "Ada nghỉ dạy vào ngày nào?",
      language: "vi",
      terms: ["ada", "nghỉ", "dạy", "vào", "ngày", "nào"],
      entities: ["Ada"],
      timeFrom: null,
      timeTo: null,
      negated: false,
    };
    expect(channelLeadersFor(viQuery, viQuery.raw)).toEqual({ vector: 6, fts: 4 });

    const crossLingual = unit({ id: "en-vec", language: "en", text: "I retired on 13 December 2019.", score: 0.015, ranks: { vector: 6 } });
    const sameLang = unit({ id: "vi-vec", language: "vi", text: "Tôi viết thư năm 1981.", score: 0.015, ranks: { vector: 6 } });
    const rescored = rescoreUnits([crossLingual, sameLang], viQuery);
    expect(rescored[0]?.id).toBe("en-vec");
    expect(rescored[0]!.score).toBeGreaterThan(rescored[1]!.score);
  });

  it("compacts sparse vector and FTS ranks densely after collapsing duplicate claim units into windows", () => {
    const units = [
      unit({ id: "w1", sourceSegmentIds: ["s1"], score: 0.05, ranks: { fts: 2, vector: 1 } }),
      unit({ id: "c1a", unitKind: "CLAIM", sourceSegmentIds: ["s1"], score: 0.02, ranks: { vector: 2 } }),
      unit({ id: "c1b", unitKind: "CLAIM", sourceSegmentIds: ["s1"], score: 0.02, ranks: { vector: 3 } }),
      unit({ id: "w2", sourceSegmentIds: ["s2"], score: 0.04, ranks: { fts: 1, vector: 4 } }),
      unit({ id: "c2a", unitKind: "CLAIM", sourceSegmentIds: ["s2"], score: 0.02, ranks: { vector: 5 } }),
      unit({ id: "target", sourceSegmentIds: ["s3"], score: 0.015, ranks: { vector: 6 } }),
    ];
    const collapsed = compactPathRanks(collapseClaimsIntoWindows(units));
    const target = collapsed.find((item) => item.id === "target");
    // After 3 duplicate claims collapse into w1/w2, target moves from raw vector rank 6 to dense rank 3.
    expect(target?.ranks.vector).toBe(3);
    const promoted = reserveChannelLeaders(collapsed, { vector: 3, fts: 2 });
    expect(promoted.slice(0, 3).map((item) => item.id)).toContain("target");
  });
});

describe("Wave 15C: claim-dense retrieval recall, segment-level rank compaction and subject leader capping", () => {
  it("sizes PER_PATH_LIMIT and TOKEN_BUDGET so claim-dense long-form corpora fill top-10 packs", () => {
    expect(PER_PATH_LIMIT).toBeGreaterThanOrEqual(60);
    expect(TOKEN_BUDGET).toBeGreaterThanOrEqual(4_800);
  });

  it("folds secondary outranking claims on the same primary segment into the highest-scoring claim and shares one dense rank per segment", () => {
    const units = [
      unit({ id: "c1a", unitKind: "CLAIM", sourceSegmentIds: ["s1"], claimIds: ["k1"], score: 0.9, ranks: { vector: 1 } }),
      unit({ id: "c1b", unitKind: "CLAIM", sourceSegmentIds: ["s1"], claimIds: ["k2"], score: 0.8, ranks: { vector: 2, fts: 3 } }),
      unit({ id: "c1c", unitKind: "CLAIM", sourceSegmentIds: ["s1"], claimIds: ["k3"], score: 0.7, ranks: { vector: 3 } }),
      unit({ id: "w1", unitKind: "SEGMENT_WINDOW", sourceSegmentIds: ["s1"], score: 0.4, ranks: { vector: 4 } }),
      unit({ id: "w2", unitKind: "SEGMENT_WINDOW", sourceSegmentIds: ["s2"], score: 0.3, ranks: { vector: 5 } }),
      unit({ id: "w3", unitKind: "SEGMENT_WINDOW", sourceSegmentIds: ["s3"], score: 0.2, ranks: { vector: 6 } }),
    ];
    const collapsed = collapseClaimsIntoWindows(units);
    // Top claim c1a stays alongside w1, while duplicate claims c1b/c1c fold into c1a.
    expect(collapsed.map((item) => item.id)).toEqual(["c1a", "w1", "w2", "w3"]);
    const topClaim = collapsed.find((item) => item.id === "c1a");
    expect(topClaim?.claimIds.sort()).toEqual(["k1", "k2", "k3"]);
    expect(topClaim?.ranks).toEqual({ vector: 1, fts: 3 });

    const compacted = compactPathRanks(collapsed);
    // c1a and w1 share primary segment s1, so both get dense vector rank 1; w2 gets 2, w3 gets 3.
    expect(compacted.find((item) => item.id === "c1a")?.ranks.vector).toBe(1);
    expect(compacted.find((item) => item.id === "w1")?.ranks.vector).toBe(1);
    expect(compacted.find((item) => item.id === "w2")?.ranks.vector).toBe(2);
    expect(compacted.find((item) => item.id === "w3")?.ranks.vector).toBe(3);
  });

  it("caps non-subject channel-leader slots when maxNonSubjectLeaders is set while keeping those units in fused rest", () => {
    const units = [
      unit({ id: "q1", authoredBySubject: false, score: 0.9, ranks: { vector: 1, fts: 1 } }),
      unit({ id: "q2", authoredBySubject: false, score: 0.8, ranks: { vector: 2, fts: 2 } }),
      unit({ id: "q3", authoredBySubject: false, score: 0.7, ranks: { fts: 3 } }),
      unit({ id: "s1", authoredBySubject: true, score: 0.5, ranks: { vector: 3 } }),
      unit({ id: "s2", authoredBySubject: true, score: 0.4, ranks: { fts: 4 } }),
    ];
    const ordered = reserveChannelLeaders(units, { vector: 3, fts: 4 }, { maxNonSubjectLeaders: 1 });
    // Only q1 takes a non-subject leader slot; s1 and s2 promote ahead of q2 and q3, and nothing is dropped.
    expect(ordered.map((item) => item.id)).toEqual(["q1", "s1", "s2", "q2", "q3"]);
  });
});
