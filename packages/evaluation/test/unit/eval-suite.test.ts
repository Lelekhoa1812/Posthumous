import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_ROOT } from "../../src/corpus";
import { loadSuite } from "../../src/eval/suite";

describe("evaluation suites", () => {
  it("checks every gold offset in the fictional suite and the Borman suite", () => {
    for (const name of ["fictional", "borman"] as const) {
      const suite = loadSuite(name);
      expect(suite.items.length).toBeGreaterThan(0);
      expect(suite.version.length).toBeGreaterThan(0);
      for (const item of suite.items) {
        for (const ref of item.references) {
          const text = readFileSync(join(FIXTURE_ROOT, ref.file), "utf8");
          expect(text.slice(ref.charStart, ref.charEnd), item.id).toBe(ref.quote);
        }
      }
    }
  });
});
