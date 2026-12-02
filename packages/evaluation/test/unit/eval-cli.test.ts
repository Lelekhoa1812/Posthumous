import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { fakePipelineAdapter } from "../../src/eval/fake-adapter";
import { main, parseArgs } from "../../src/eval/cli";
import { runEval } from "../../src/eval/run";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("evaluation cli", () => {
  it("parses the suite flags", () => {
    expect(parseArgs(["--suite", "borman", "--mode", "live", "--out", "eval-results", "--limit", "3", "--lang", "en"])).toEqual({
      suite: "borman",
      set: "base",
      mode: "live",
      out: "eval-results",
      limit: 3,
      lang: "en",
    });
    expect(parseArgs(["--suite", "borman", "--mode", "diagnostic"])).toMatchObject({ mode: "diagnostic", set: "base", out: "eval-results/borman-diagnostic" });
    expect(parseArgs(["--suite", "borman", "--mode", "diagnostic", "--set", "pressure"])).toMatchObject({ set: "pressure", out: "eval-results/borman-diagnostic-pressure" });
    expect(() => parseArgs(["--suite", "borman", "--mode", "diagnostic", "--set", "hard"])).toThrow(/unknown argument/);
    expect(parseArgs(["--suite", "fictional", "--mode", "product", "--out", "x"]).mode).toBe("product");
    expect(parseArgs(["--", "--", "--suite", "borman", "--mode", "diagnostic"]).suite).toBe("borman");
    expect(() => parseArgs(["--suite", "other"])).toThrow(/unknown argument/);
  });

  it("fails loudly when the test branch is not configured", async () => {
    const previousFake = process.env.EVAL_ALLOW_FAKE;
    const previousNode = process.env.NODE_ENV;
    const previousTest = process.env.NEON_POSTGRES_URL_TEST;
    delete process.env.EVAL_ALLOW_FAKE;
    process.env.NODE_ENV = "test";
    process.env.NEON_POSTGRES_URL_TEST = "";
    const out = mkdtempSync(join(tmpdir(), "posthumous-eval-live-"));
    await expect(main(["--suite", "fictional", "--mode", "cassette", "--out", out])).rejects.toThrow(/NEON_POSTGRES_URL_TEST/);
    process.env.NODE_ENV = "production";
    process.env.EVAL_ALLOW_FAKE = "1";
    await expect(main(["--suite", "fictional", "--mode", "cassette", "--out", out])).rejects.toThrow(/production rejects/);
    if (previousFake === undefined) delete process.env.EVAL_ALLOW_FAKE;
    else process.env.EVAL_ALLOW_FAKE = previousFake;
    if (previousNode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNode;
    if (previousTest === undefined) delete process.env.NEON_POSTGRES_URL_TEST;
    else process.env.NEON_POSTGRES_URL_TEST = previousTest;
  });

  it("writes a passing report for the fake adapter and exits 1 when a gate fails", async () => {
    const passDir = mkdtempSync(join(tmpdir(), "posthumous-eval-pass-"));
    const passed = await runEval({
      suite: "fictional",
      mode: "cassette",
      outDir: passDir,
      adapter: fakePipelineAdapter("pass"),
      mock: true,
      gitSha: "test-sha",
      now: () => new Date("2026-12-01T00:00:00.000Z"),
    });
    // The base set cannot satisfy the pressure gates, so the run exits 1. Only those gates may block.
    expect(passed.exitCode).toBe(1);
    expect(passed.report.hardFailed).toBe(true);
    expect(passed.report.gates.find((gate) => gate.id === "recall_at_10")?.status).toBe("pass");
    expect(passed.report.gates.filter((gate) => gate.hard && gate.status !== "pass").every((gate) => /^(MR|AG|ST)-/.test(gate.id))).toBe(true);
    expect(passed.report.gitSha).toBe("test-sha");
    expect(passed.report.mock).toBe(true);
    const passMd = readFileSync(join(passDir, "report.md"), "utf8");
    expect(passMd).toContain("Mock adapter: yes.");
    expect(passMd).toContain("automated proxies");
    expect(passMd).toContain("not_measured");

    const failDir = mkdtempSync(join(tmpdir(), "posthumous-eval-fail-"));
    const tsx = join(PACKAGE_ROOT, "node_modules/.bin/tsx");
    const child = spawnSync(tsx, ["src/eval/cli.ts", "--suite", "fictional", "--mode", "cassette", "--out", failDir, "--limit", "4"], {
      cwd: PACKAGE_ROOT,
      env: { ...process.env, EVAL_ALLOW_FAKE: "1", NODE_ENV: "test" },
      encoding: "utf8",
    });
    expect(child.status).toBe(1);
    const report = JSON.parse(readFileSync(join(failDir, "report.json"), "utf8")) as { hardFailed: boolean; failures: { question: string; expectedOutcome: string; actualOutcome: string; utterances: unknown[] }[] };
    expect(report.hardFailed).toBe(true);
    expect(report.failures[0]?.question).toContain("born");
    expect(report.failures[0]?.expectedOutcome).toBe("ANSWER");
    expect(report.failures[0]?.actualOutcome).toBe("ANSWER");
    expect(report.failures[0]?.utterances.length).toBeGreaterThan(0);
    const markdown = readFileSync(join(failDir, "report.md"), "utf8");
    expect(markdown).toContain("Expected outcome: ANSWER.");
  });
});
