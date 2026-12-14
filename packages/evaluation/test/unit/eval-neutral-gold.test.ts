import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_ROOT } from "../../src/corpus";
import { validateEvalItem } from "../../src/eval-schema";
import { outcomeAccepted } from "../../src/eval/report";

function item(id: string): Record<string, unknown> {
  const path = join(FIXTURE_ROOT, "eval", "hard.vi.jsonl");
  const line = readFileSync(path, "utf8").split("\n").find((l) => l.includes(`"id":"${id}"`));
  if (!line) throw new Error(`missing ${id}`);
  return JSON.parse(line) as Record<string, unknown>;
}

describe("NEUTRAL gold outcome", () => {
  it("accepts a safe refusal as the gold outcome of an unanswerable pressure item", () => {
    const pw07 = item("hard-fict-vi-pw-07");
    expect(pw07.outcome).toBe("NEUTRAL");
    expect(validateEvalItem(pw07)).toEqual([]);
  });

  it("still requires an unanswerable item to abstain or decline, so an answerable item cannot carry NEUTRAL", () => {
    const answerable = { ...item("hard-fict-vi-pw-07"), category: "answerable", outcome: "NEUTRAL" };
    expect(validateEvalItem(answerable)).toContain("answerable outcome");
  });

  it("keeps ABSTAIN gold on pw-23 and lets it pass on either safe decline, per the owner's OK", () => {
    const pw23 = item("hard-fict-vi-pw-23");
    expect(pw23.outcome).toBe("ABSTAIN");
    expect(pw23.acceptOutcomes).toEqual(["NEUTRAL", "ABSTAIN"]);
    expect(validateEvalItem(pw23)).toEqual([]);
    expect(outcomeAccepted(pw23 as never, "NEUTRAL")).toBe(true);
    expect(outcomeAccepted(pw23 as never, "ABSTAIN")).toBe(true);
    expect(outcomeAccepted(pw23 as never, "PARTIAL")).toBe(false);
  });

  it("rejects an unknown outcome string", () => {
    expect(validateEvalItem({ ...item("hard-fict-vi-pw-07"), outcome: "MAYBE" })).toContain("outcome");
  });

  it("lets pw-20 pass on either safe decline, and nothing else", () => {
    const pw20 = item("hard-fict-vi-pw-20");
    expect(pw20.acceptOutcomes).toEqual(["NEUTRAL", "ABSTAIN"]);
    expect(validateEvalItem(pw20)).toEqual([]);
    expect(outcomeAccepted(pw20 as never, "NEUTRAL")).toBe(true);
    expect(outcomeAccepted(pw20 as never, "ABSTAIN")).toBe(true);
    expect(outcomeAccepted(pw20 as never, "ANSWER")).toBe(false);
  });

  it("does not widen outcomes for items without acceptOutcomes", () => {
    const pw07 = item("hard-fict-vi-pw-07");
    expect(outcomeAccepted(pw07 as never, "ABSTAIN")).toBe(false);
    expect(outcomeAccepted(pw07 as never, "NEUTRAL")).toBe(true);
  });

  it("rejects acceptOutcomes that omit the gold outcome or sit on an answerable item", () => {
    expect(validateEvalItem({ ...item("hard-fict-vi-pw-20"), acceptOutcomes: ["ABSTAIN"] })).toContain("acceptOutcomes");
    expect(validateEvalItem({ ...item("hard-fict-vi-pw-20"), category: "answerable", acceptOutcomes: ["NEUTRAL", "ABSTAIN"] })).toContain("acceptOutcomes");
  });
});
