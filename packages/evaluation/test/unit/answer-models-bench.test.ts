import { describe, expect, it } from "vitest";
import {
  extractivePick,
  firstPropositionAt,
  firstPropositionSlice,
  loadCases,
  planThenVerifyMs,
  renderMeasurements,
  type CallRow,
} from "../../src/bench/answer-models";

describe("answer model bench", () => {
  it("builds 30 fixture packs and keeps every reference quote", () => {
    const cases = loadCases();
    expect(cases).toHaveLength(30);
    const kinds = new Set(cases.map((row) => `${row.language}:${row.category}:${row.outcome}`));
    expect(kinds.has("en:answerable:ANSWER")).toBe(true);
    expect(kinds.has("vi:answerable:ANSWER")).toBe(true);
    expect(kinds.has("en:unanswerable:ABSTAIN")).toBe(true);
    expect(kinds.has("vi:unanswerable:ABSTAIN")).toBe(true);
    expect(cases.some((row) => row.outcome === "PARTIAL")).toBe(true);
    expect(cases.some((row) => row.id.startsWith("borman-"))).toBe(true);
    for (const row of cases) {
      const text = row.pack.units.map((unit) => unit.text).join("\n");
      for (const quote of row.goldQuotes) expect(text).toContain(quote);
      expect(row.pack.units.length).toBeGreaterThan(0);
    }
  });

  it("reads the first streamed proposition", () => {
    const raw = '{"outcome":"ANSWER","propositions":[{"id":"p1","text":"I was born on 12 March 1948 in Huế.","kind":"DIRECT","support":[{"unitId":"u1","quote":"I was born on 12 March 1948 in Huế."}],"claimIds":[],"directQuote":true}],"clipUnitId":null}';
    const mid = Math.floor(raw.length * 0.55);
    const found = firstPropositionAt([
      { t: 40, kind: "reasoning", text: "think" },
      { t: 120, kind: "content", text: raw.slice(0, mid) },
      { t: 180, kind: "content", text: raw.slice(mid) },
    ]);
    expect(found.ms).toBe(180);
    expect(firstPropositionSlice(raw)).toContain('"id":"p1"');
  });

  it("opens the extractive gate only when lexical and vector agree", () => {
    const pass = extractivePick([
      { id: "a", lexical: 0.5, cosine: 0.6, subject: true },
      { id: "b", lexical: 0.1, cosine: 0.4, subject: true },
    ]);
    expect(pass).toEqual({ pass: true, id: "a" });
    const block = extractivePick([
      { id: "a", lexical: 0.5, cosine: 0.3, subject: true },
      { id: "b", lexical: 0.1, cosine: 0.9, subject: true },
    ]);
    expect(block.pass).toBe(false);
  });

  it("adds the fixed stages to a plan time", () => {
    expect(planThenVerifyMs(900)).toBe(80 + 20 + 180 + 900 + 30 + 80);
  });

  it("renders a warm latency row", () => {
    const row = (cold: boolean, latencyMs: number): CallRow => ({
      model: "example",
      provider: "nim",
      stage: "plan",
      thinking: "off",
      questionId: cold ? "q0" : "q1",
      category: "answerable",
      expected: "ANSWER",
      cold,
      latencyMs,
      ttftMs: 100,
      p1Ms: 200,
      p1Verified: true,
      schemaValid: true,
      verifierPass: true,
      abstainCorrect: null,
      exactQuote: true,
      goldHit: true,
      errorClass: "ok",
      attemptOutcome: "ok",
      status: 200,
    });
    const md = renderMeasurements([row(true, 900), row(false, 400)], []);
    expect(md).toContain("example");
    expect(md).toContain("400");
  });
});
