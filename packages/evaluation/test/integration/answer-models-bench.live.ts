import { describe, it } from "vitest";

const live = process.env.BENCH_LIVE === "1";
const suite = live ? describe : describe.skip;

suite("answer model bench live", () => {
  it(
    "measures plan, entailment, and style",
    async () => {
      const { runBench } = await import("../../src/bench/answer-models");
      const limit = process.env.BENCH_LIMIT ? Number(process.env.BENCH_LIMIT) : undefined;
      await runBench({
        ...(limit ? { limit } : {}),
        ...(process.env.BENCH_MODELS ? { models: process.env.BENCH_MODELS.split(",").filter(Boolean) } : {}),
        ...(process.env.BENCH_FRESH === "1" ? { fresh: true } : {}),
      });
    },
    60 * 60 * 1000,
  );
});
