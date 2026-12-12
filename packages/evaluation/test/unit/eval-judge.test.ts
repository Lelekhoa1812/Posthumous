import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CompleteOptions, Reply, Router } from "@posthumous/router";
import { FIXTURE_ROOT } from "../../src/corpus";
import { agreement, CALIBRATION } from "../../src/eval/judge-calibration";
import { judgeLabel, judgeProposition, judgeStyle, PROPOSITION_JUDGE_PROMPT, scoreCalibration, StyleJudgeSchema } from "../../src/eval/judge";

function reply(json: unknown): Reply {
  return {
    text: JSON.stringify(json),
    json,
    model: "fake-judge",
    provider: "fake",
    keyFp: "fp",
    finishReason: "stop",
    usage: {},
    attempts: [],
    elapsedMs: 1,
    ttftMs: 1,
  };
}

function router(complete: (opts: CompleteOptions) => Reply): Router {
  return {
    complete: async (opts) => complete(opts),
    stream: async function* stream() {
      yield { type: "done" };
    },
  };
}

describe("evaluation judge", () => {
  it("labels the calibration set from the fictional spans and scores agreement", () => {
    expect(CALIBRATION).toHaveLength(20);
    const labels = new Set(CALIBRATION.map((row) => row.label));
    expect(labels).toEqual(new Set(["supported", "contradicted", "unsupported"]));
    for (const row of CALIBRATION) {
      const text = readFileSync(join(FIXTURE_ROOT, row.file), "utf8");
      expect(text.slice(row.charStart, row.charEnd)).toBe(row.quote);
    }
    const pairs = CALIBRATION.map((row) => ({ human: row.label, judge: row.label }));
    expect(agreement(pairs)).toMatchObject({ numerator: 20, denominator: 20, value: 1 });
    pairs[0] = { human: "supported", judge: "contradicted" };
    expect(agreement(pairs)).toMatchObject({ numerator: 19, denominator: 20 });
    expect(judgeLabel({ supported: true, contradicted: true })).toBe("conflict");
    expect(judgeLabel({ supported: false, contradicted: false })).toBe("unsupported");
  });

  it("calls the llm role with a schema and no tools", async () => {
    let seen: CompleteOptions | undefined;
    const result = await judgeProposition(
      router((opts) => {
        seen = opts;
        return reply({ supported: true, contradicted: false, unsupportedDetail: "the span states the date" });
      }),
      { proposition: "She arrived in 1979.", spans: [{ quote: "I arrived in Melbourne on 14 February 1979." }] },
    );
    expect(result.supported).toBe(true);
    expect(seen?.role).toBe("llm");
    expect(seen && "tools" in seen).toBe(false);
    expect(seen?.schema && typeof seen.schema).toBe("object");
    const style = StyleJudgeSchema.parse({ soundsSpoken: 4, inCharacter: 3, warmth: 5, tooLong: false, robotic: false, reasons: "short and spoken" });
    expect(style.warmth).toBe(5);
    await judgeStyle(
      router(() => reply(style)),
      { question: "How did you feel?", answer: "I was really concerned.", subjectName: "Mai Linh" },
    );
  });

  it("reports full agreement when the judge matches the hand labels", async () => {
    const metric = await scoreCalibration(router((opts) => {
      const user = opts.messages.find((message) => message.role === "user");
      const body = JSON.parse(String(user?.content)) as { proposition?: string };
      const row = CALIBRATION.find((item) => item.proposition === body.proposition);
      const label = row?.label ?? "unsupported";
      return reply({
        supported: label === "supported",
        contradicted: label === "contradicted",
        unsupportedDetail: label === "unsupported" ? "not in the span" : "",
      });
    }));
    expect(metric).toMatchObject({ status: "measured", numerator: 20, denominator: 20 });
  });

  it("treats the English and Vietnamese source labels as provenance", () => {
    for (const label of ['From "<title>":', 'In "<title>", a relation wrote:', 'Trong "<title>":', 'Trong "<title>", người <relation> viết:']) {
      expect(PROPOSITION_JUDGE_PROMPT).toContain(label);
    }
  });
});
