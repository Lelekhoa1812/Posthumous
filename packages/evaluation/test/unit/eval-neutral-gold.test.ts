import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_ROOT } from "../../src/corpus";
import { validateEvalItem } from "../../src/eval-schema";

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

  it("keeps ABSTAIN on pw-23, which the owner did not relabel", () => {
    expect(item("hard-fict-vi-pw-23").outcome).toBe("ABSTAIN");
  });

  it("rejects an unknown outcome string", () => {
    expect(validateEvalItem({ ...item("hard-fict-vi-pw-07"), outcome: "MAYBE" })).toContain("outcome");
  });
});
