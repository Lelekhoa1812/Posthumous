import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { STYLE_JUDGE_RUBRIC_VERSION } from "../../src/eval/judge";

describe("naturalness rubric pin", () => {
  it("the rubric file and the judge constant carry the same version", () => {
    const file = readFileSync(resolve(__dirname, "../../fixtures/eval/judge/naturalness-rubric.md"), "utf8");
    expect(file).toContain(`(judge version ${STYLE_JUDGE_RUBRIC_VERSION})`);
  });
});
