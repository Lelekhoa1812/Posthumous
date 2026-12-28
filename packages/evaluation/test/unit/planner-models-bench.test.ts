import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const bench = readFileSync(resolve(__dirname, "../../src/bench/planner-models.ts"), "utf8");

describe("planner-models bench retrieve", () => {
  it("passes the eval retrieve deadline so a two-part hop can use that budget", () => {
    expect(bench).toContain("retrieveBudgetMs: productDeadlines().retrieveMs ?? 8_000");
  });
});
