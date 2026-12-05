import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CONVERSATION_CASSETTES,
  FRAME_MS,
  isBackchannelOrNonSpeech,
  isDecisiveInterruption,
  runConversationSuite,
  type ConversationReport,
} from "../../src/conversation";
import { main, parseArgs } from "../../src/eval/cli";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("offline conversation evaluation cassettes (E1 + E5)", () => {
  it("provides >= 30 deterministic bilingual cassettes covering all E1 and E5 categories", () => {
    expect(CONVERSATION_CASSETTES.length).toBeGreaterThanOrEqual(30);

    const ids = new Set(CONVERSATION_CASSETTES.map((item) => item.id));
    expect(ids.size).toBe(CONVERSATION_CASSETTES.length);

    const languages = new Set(CONVERSATION_CASSETTES.map((item) => item.language));
    expect(languages).toEqual(new Set(["en", "vi"]));

    const categories = new Set(CONVERSATION_CASSETTES.map((item) => item.category));
    expect(categories).toEqual(
      new Set(["normal_turn", "hesitation", "short_utterance", "backchannel", "interruption", "noise", "echo_grace"]),
    );

    // Every cassette must have strictly monotonic 32 ms frame timestamps.
    for (const cassette of CONVERSATION_CASSETTES) {
      expect(cassette.frames.length, cassette.id).toBeGreaterThan(0);
      for (let index = 0; index < cassette.frames.length; index += 1) {
        expect(cassette.frames[index]?.tMs, `${cassette.id}[${index}]`).toBe(index * FRAME_MS);
      }
    }
  });

  it("classifies EN and VI backchannels vs true interruptions accurately", () => {
    for (const phrase of ["yeah", "mm-hm", "right", "uh-huh", "i see"]) {
      expect(isBackchannelOrNonSpeech(phrase, "en"), phrase).toBe(true);
      expect(isDecisiveInterruption(phrase, "en"), phrase).toBe(false);
    }

    for (const phrase of ["ừ", "ừm", "dạ", "vâng", "đúng rồi", "vậy à"]) {
      expect(isBackchannelOrNonSpeech(phrase, "vi"), phrase).toBe(true);
      expect(isDecisiveInterruption(phrase, "vi"), phrase).toBe(false);
    }

    for (const phrase of ["wait", "stop", "what year was that?"]) {
      expect(isBackchannelOrNonSpeech(phrase, "en"), phrase).toBe(false);
      expect(isDecisiveInterruption(phrase, "en"), phrase).toBe(true);
    }

    for (const phrase of ["dừng lại", "khoan đã", "chuyện đó năm nào?"]) {
      expect(isBackchannelOrNonSpeech(phrase, "vi"), phrase).toBe(false);
      expect(isDecisiveInterruption(phrase, "vi"), phrase).toBe(true);
    }
  });

  it("passes every conversation gate deterministically on the full offline cassette suite", () => {
    const fixedNow = () => new Date("2026-12-05T00:00:00.000Z");
    const first = runConversationSuite({ gitSha: "test-sha", now: fixedNow });
    const second = runConversationSuite({ gitSha: "test-sha", now: fixedNow });

    expect(first.exitCode).toBe(0);
    expect(first.report.hardFailed).toBe(false);
    expect(first.report.failures).toEqual([]);
    expect(first.report).toEqual(second.report);

    const gateMap = new Map(first.report.gates.map((gate) => [gate.id, gate]));
    expect(gateMap.get("eot_false_cutoff_en")?.status).toBe("pass");
    expect(gateMap.get("eot_false_cutoff_vi")?.status).toBe("pass");
    expect(gateMap.get("barge_in_stop_p95_ms")?.status).toBe("pass");
    expect(gateMap.get("backchannel_false_barge_in")?.status).toBe("pass");
    expect(gateMap.get("backchannel_resume_rate")?.status).toBe("pass");
    expect(gateMap.get("noise_false_onset")?.status).toBe("pass");

    expect(first.report.metrics.eotFalseCutoffEn.rate).toBe(0);
    expect(first.report.metrics.eotFalseCutoffVi.rate).toBe(0);
    expect(first.report.metrics.bargeIn.stopped).toBe(first.report.metrics.bargeIn.total);
    expect(first.report.metrics.bargeIn.stopFromConfirmationP95Ms).toBeLessThanOrEqual(300);
    expect(first.report.metrics.bargeIn.stopFromOnsetP95Ms).toBeGreaterThan(300);
    expect(first.report.metrics.backchannel.falseBargeInRate).toBe(0);
    expect(first.report.metrics.backchannel.resumeRate).toBe(1);
    expect(first.report.metrics.noise.falseOnsets).toBe(0);

    // Barge-in gate detail reports both confirmation stop p95 and total from onset p95.
    expect(gateMap.get("barge_in_stop_p95_ms")?.detail).toContain("total from onset p95");
  });

  it("fails backchannel gates when a regression treats backchannels as barge-ins", () => {
    const result = runConversationSuite({
      policy: { treatBackchannelsAsBargeIn: true },
      gitSha: "regression-sha",
    });

    expect(result.exitCode).toBe(1);
    expect(result.report.hardFailed).toBe(true);

    const gateMap = new Map(result.report.gates.map((gate) => [gate.id, gate]));
    expect(gateMap.get("backchannel_false_barge_in")?.status).toBe("fail");
    expect(gateMap.get("backchannel_resume_rate")?.status).toBe("fail");
    expect(result.report.metrics.backchannel.falseBargeIns).toBeGreaterThan(0);
    expect(result.report.metrics.backchannel.resumeRate).toBeLessThan(0.95);

    // Unrelated gates must stay green.
    expect(gateMap.get("eot_false_cutoff_en")?.status).toBe("pass");
    expect(gateMap.get("eot_false_cutoff_vi")?.status).toBe("pass");
    expect(gateMap.get("noise_false_onset")?.status).toBe("pass");
  });

  it("fails noise_false_onset when onset RMS floor is dropped", () => {
    const result = runConversationSuite({
      policy: { onsetRmsFloor: 0 },
      gitSha: "regression-sha",
    });

    expect(result.exitCode).toBe(1);
    expect(result.report.hardFailed).toBe(true);
    const gateMap = new Map(result.report.gates.map((gate) => [gate.id, gate]));
    expect(gateMap.get("noise_false_onset")?.status).toBe("fail");
    expect(result.report.metrics.noise.falseOnsets).toBeGreaterThan(0);
  });

  it("fails noise_false_onset when barge-in grace window or barge-in RMS floor is dropped", () => {
    const noGrace = runConversationSuite({ policy: { bargeInGraceMs: 0 }, gitSha: "regression-sha" });
    expect(noGrace.exitCode).toBe(1);
    expect(noGrace.report.gates.find((gate) => gate.id === "noise_false_onset")?.status).toBe("fail");
    expect(noGrace.report.metrics.noise.falseBargeIns).toBeGreaterThan(0);

    const noFloor = runConversationSuite({ policy: { bargeInRmsFloor: 0 }, gitSha: "regression-sha" });
    expect(noFloor.exitCode).toBe(1);
    expect(noFloor.report.gates.find((gate) => gate.id === "noise_false_onset")?.status).toBe("fail");
    expect(noFloor.report.metrics.noise.falseBargeIns).toBeGreaterThan(0);
  });

  it("fails EN and VI false-cutoff gates when hesitant pause tolerance is collapsed", () => {
    const result = runConversationSuite({
      policy: { hesitantEndMs: 1500 },
      gitSha: "regression-sha",
    });

    expect(result.exitCode).toBe(1);
    expect(result.report.hardFailed).toBe(true);
    const gateMap = new Map(result.report.gates.map((gate) => [gate.id, gate]));
    expect(gateMap.get("eot_false_cutoff_en")?.status).toBe("fail");
    expect(gateMap.get("eot_false_cutoff_vi")?.status).toBe("fail");
    expect(result.report.metrics.eotFalseCutoffEn.numerator).toBeGreaterThan(0);
    expect(result.report.metrics.eotFalseCutoffVi.numerator).toBeGreaterThan(0);
  });

  it("fails barge_in_stop_p95_ms when local playback stop exceeds 300 ms", () => {
    const result = runConversationSuite({
      policy: { playbackStopLatencyMs: 350 },
      gitSha: "regression-sha",
    });

    expect(result.exitCode).toBe(1);
    expect(result.report.hardFailed).toBe(true);
    const gate = result.report.gates.find((item) => item.id === "barge_in_stop_p95_ms");
    expect(gate?.status).toBe("fail");
    expect(result.report.metrics.bargeIn.stopFromConfirmationP95Ms).toBe(350);
  });

  it("writes report.json and report.md with numbers and scenario IDs only (zero transcript text)", () => {
    const outDir = mkdtempSync(join(tmpdir(), "posthumous-conv-report-"));
    const result = runConversationSuite({
      outDir,
      gitSha: "test-sha",
      now: () => new Date("2026-12-05T00:00:00.000Z"),
    });

    expect(result.exitCode).toBe(0);
    const rawJson = readFileSync(join(outDir, "report.json"), "utf8");
    const rawMd = readFileSync(join(outDir, "report.md"), "utf8");
    const parsed = JSON.parse(rawJson) as ConversationReport;

    expect(parsed.suite).toBe("conversation");
    expect(parsed.offline).toBe(true);
    expect(parsed.hardFailed).toBe(false);
    expect(parsed.scenarios).toBe(CONVERSATION_CASSETTES.length);
    expect(rawMd).toContain("# Conversation Evaluation Report (E1 + E5)");
    expect(rawMd).toContain("eot_false_cutoff_en");
    expect(rawMd).toContain("barge_in_stop_p95_ms");

    // Invariant 7: scripted transcript text must never appear in report artefacts.
    for (const forbidden of [
      "what year was that?",
      "chuyện đó năm nào?",
      "đúng rồi",
      "khoan đã",
      "dừng lại",
      "vậy à",
      "i see",
    ]) {
      expect(rawJson).not.toContain(forbidden);
      expect(rawMd).not.toContain(forbidden);
    }
  });

  it("wires --suite conversation in cli.ts cleanly offline with zero live keys", async () => {
    expect(parseArgs(["--", "--suite", "conversation"])).toEqual({
      suite: "conversation",
      set: "base",
      mode: "cassette",
      out: "eval-results/conversation-cassette",
    });
    expect(() => parseArgs(["--suite", "conversation", "--mode", "live"])).toThrow(/offline only/);
    expect(() => parseArgs(["--suite", "conversation", "--mode", "product"])).toThrow(/offline only/);

    const outDir = mkdtempSync(join(tmpdir(), "posthumous-conv-cli-"));
    const code = await main(["--suite", "conversation", "--out", outDir]);
    expect(code).toBe(0);

    const parsed = JSON.parse(readFileSync(join(outDir, "report.json"), "utf8")) as ConversationReport;
    expect(parsed.hardFailed).toBe(false);
    expect(parsed.gates.every((gate) => gate.status === "pass")).toBe(true);

    // End-to-end CLI invocation with stripped environment (zero API keys or database URLs).
    const cliDir = mkdtempSync(join(tmpdir(), "posthumous-conv-spawn-"));
    const tsx = join(PACKAGE_ROOT, "node_modules/.bin/tsx");
    const child = spawnSync(tsx, ["src/eval/cli.ts", "--", "--suite", "conversation", "--out", cliDir], {
      cwd: PACKAGE_ROOT,
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" },
      encoding: "utf8",
    });
    expect(child.status).toBe(0);
    const cliReport = JSON.parse(readFileSync(join(cliDir, "report.json"), "utf8")) as ConversationReport;
    expect(cliReport.hardFailed).toBe(false);
    expect(cliReport.scenarios).toBe(CONVERSATION_CASSETTES.length);
  });
});
