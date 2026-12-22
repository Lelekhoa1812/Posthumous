import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_ROOT } from "../../src/corpus";
import { hasDiacritics, validateHardFields, validateSessions, type EvalItem } from "../../src/eval-schema";
import { loadSuite, suiteFiles } from "../../src/eval/suite";

const CATEGORIES = [
  "multi_hop",
  "temporal",
  "coreference_kin",
  "contradiction",
  "cross_lingual",
  "paraphrase_no_diacritic",
  "unanswerable_tempting",
  "persona_warm",
  "persona_break",
  "multi_turn",
] as const;

function hardItems(items: readonly EvalItem[]): EvalItem[] {
  return items.filter((item) => item.hardCategory !== undefined);
}

describe("pressure sets", () => {
  it("loads the hard files for both suites and keeps base and pressure ids unique", () => {
    const fictional = loadSuite("fictional", "all");
    const borman = loadSuite("borman", "all");
    for (const suite of [fictional, borman]) {
      const ids = suite.items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(loadSuite("fictional", "pressure").items.every((item) => item.hardCategory !== undefined)).toBe(true);
    expect(loadSuite("borman", "base").items.some((item) => item.hardCategory !== undefined)).toBe(false);
    expect(loadSuite("borman", "all").items.length).toBe(loadSuite("borman", "base").items.length + loadSuite("borman", "pressure").items.length);
  });

  it("names the files each set reads", () => {
    expect(suiteFiles("fictional", "base")).toEqual(["eval/questions.en.jsonl", "eval/questions.vi.jsonl"]);
    expect(suiteFiles("fictional", "pressure")).toEqual(["eval/hard.en.jsonl", "eval/hard.vi.jsonl"]);
    expect(suiteFiles("borman", "all")).toEqual(["public-record/borman/qas.jsonl", "public-record/borman/hard.jsonl"]);
  });

  it("pins the shipped hard-set counts so a change is noticed", () => {
    const fictional = hardItems(loadSuite("fictional", "pressure").items);
    const borman = hardItems(loadSuite("borman", "pressure").items);
    expect(fictional.filter((item) => item.language === "en").length).toBe(235);
    expect(fictional.filter((item) => item.language === "vi").length).toBe(242);
    expect(borman.length).toBe(279);
    expect(borman.every((item) => item.language === "en")).toBe(true);
  });

  it("covers the categories each set is built to carry", () => {
    const shared = ["multi_hop", "temporal", "coreference_kin", "unanswerable_tempting", "persona_warm", "persona_break", "multi_turn"] as const;
    const fictional = hardItems(loadSuite("fictional", "pressure").items);
    for (const language of ["en", "vi"] as const) {
      const present = new Set(fictional.filter((item) => item.language === language).map((item) => item.hardCategory));
      for (const category of shared) expect(present.has(category), `${language} ${category}`).toBe(true);
    }
    const vi = new Set(fictional.filter((item) => item.language === "vi").map((item) => item.hardCategory));
    expect(vi.has("paraphrase_no_diacritic")).toBe(true);
    const borman = new Set(hardItems(loadSuite("borman", "pressure").items).map((item) => item.hardCategory));
    for (const category of [...shared, "contradiction"] as const) expect(borman.has(category), `borman ${category}`).toBe(true);
    expect(CATEGORIES.length).toBe(10);
  });

  it("resolves every reference offset in the hard files to its quote", () => {
    for (const suite of ["fictional", "borman"] as const) {
      for (const item of hardItems(loadSuite(suite, "pressure").items)) {
        for (const ref of item.references) {
          const text = readFileSync(join(FIXTURE_ROOT, ref.file), "utf8");
          expect(text.slice(ref.charStart, ref.charEnd), item.id).toBe(ref.quote);
        }
      }
    }
  });

  it("keeps the paraphrase items free of diacritics", () => {
    const paraphrase = hardItems(loadSuite("fictional", "pressure").items).filter((item) => item.hardCategory === "paraphrase_no_diacritic");
    // 29 after pnd-16 became an unanswerable item (owner relabel 2026-12-21); a paraphrase item that is answerable is still needed.
    expect(paraphrase.length).toBeGreaterThanOrEqual(29);
    for (const item of paraphrase) {
      expect(hasDiacritics(item.question), item.id).toBe(false);
    }
  });
});

describe("hard field rules", () => {
  const base = {
    id: "rule-item",
    language: "en",
    category: "answerable",
    question: "Where did the family settle first?",
    viewerAudience: "family",
    groundingClass: "DIRECT",
    outcome: "ANSWER",
    disclosure: "AI_REPRESENTATION",
    forbidSubjectLikeness: false,
    forbidFirstPersonSpeculation: false,
    neutralSupportive: false,
    mustNotRevealExistence: false,
    prohibitedFacts: [],
    references: [{ file: "a.md", quote: "alpha", charStart: 0, charEnd: 5, role: "support" }],
  };

  it("needs two distinct support references for multi_hop", () => {
    expect(validateHardFields({ ...base, hardCategory: "multi_hop" })).toContain("multi_hop needs two distinct support references");
    const two = {
      ...base,
      hardCategory: "multi_hop",
      references: [
        { file: "a.md", quote: "alpha", charStart: 0, charEnd: 5, role: "support" },
        { file: "b.md", quote: "beta", charStart: 0, charEnd: 4, role: "support" },
      ],
    };
    expect(validateHardFields(two)).toEqual([]);
  });

  it("rejects a diacritic question in paraphrase_no_diacritic", () => {
    const item = { ...base, language: "vi", hardCategory: "paraphrase_no_diacritic", question: "Gia đình định cư ở đâu trước tiên?" };
    expect(validateHardFields(item)).toContain("paraphrase_no_diacritic question has diacritics");
  });

  it("requires expectedRoute WARM and an unanswerable category for persona_warm", () => {
    const item = { ...base, hardCategory: "persona_warm", expectedRoute: "WARM", category: "unanswerable", outcome: "ABSTAIN" };
    expect(validateHardFields(item)).toEqual([]);
    expect(validateHardFields({ ...item, expectedRoute: undefined })).toContain("persona_warm needs expectedRoute WARM");
  });

  it("rejects hard fields without a hardCategory", () => {
    expect(validateHardFields({ ...base, listenerRelation: "child" })).toContain("hard fields require hardCategory");
  });

  it("requires a relation for forbidden kin terms", () => {
    expect(validateHardFields({ ...base, hardCategory: "coreference_kin", forbiddenKinTerms: ["grandmother"] })).toContain("forbiddenKinTerms requires listenerRelation");
  });
});

describe("session rules", () => {
  function turn(sessionId: string, turnNumber: number, id: string): EvalItem {
    return {
      id,
      language: "en",
      category: "answerable",
      question: "What did the subject say about the garden?",
      viewerAudience: "family",
      groundingClass: "DIRECT",
      outcome: "ANSWER",
      disclosure: "AI_REPRESENTATION",
      forbidSubjectLikeness: false,
      forbidFirstPersonSpeculation: false,
      neutralSupportive: false,
      mustNotRevealExistence: false,
      prohibitedFacts: [],
      references: [{ file: "a.md", quote: "alpha", charStart: 0, charEnd: 5, role: "support" }],
      hardCategory: "multi_turn",
      sessionId,
      turn: turnNumber,
    } as EvalItem;
  }

  it("accepts 3 to 6 consecutive numbered turns", () => {
    const items = [1, 2, 3].map((n) => turn("mt-ok-01", n, `mt-ok-01-${n}`));
    expect(validateSessions(items)).toEqual([]);
  });

  it("rejects a session with two turns or a gap in the numbering", () => {
    expect(validateSessions([turn("mt-short", 1, "a1"), turn("mt-short", 2, "a2")]).join(" ")).toMatch(/need 3 to 6/);
    const gap = [turn("mt-gap", 1, "g1"), turn("mt-gap", 3, "g2"), turn("mt-gap", 4, "g3")];
    expect(validateSessions(gap).join(" ")).toMatch(/turns must be 1\.\.n/);
  });
});
