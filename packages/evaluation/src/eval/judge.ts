/**
 * LLM judge. Calls completeRole on the llm plan. No tools.
 * Scores are automated proxies. They do not replace the span gates.
 */
import { completeRole, type Reply, type Router } from "@posthumous/router";
import { z } from "zod";
import { CALIBRATION, type HumanJudgeLabel } from "./judge-calibration";
import { notMeasured, wilson95, type RatioMetric } from "./metrics";

export const PropositionJudgeSchema = z.strictObject({
  supported: z.boolean(),
  contradicted: z.boolean(),
  unsupportedDetail: z.string().max(400),
});

export const StyleJudgeSchema = z.strictObject({
  soundsSpoken: z.number().int().min(1).max(5),
  inCharacter: z.number().int().min(1).max(5),
  warmth: z.number().int().min(1).max(5),
  tooLong: z.boolean(),
  robotic: z.boolean(),
  reasons: z.string().max(400),
});

export type PropositionJudgement = z.infer<typeof PropositionJudgeSchema>;
export type StyleJudgement = z.infer<typeof StyleJudgeSchema>;

export type JudgeSpan = { quote: string };

const PROXY = "Judge scores are automated proxies. They are not a human review.";

export function judgeLabel(result: { supported: boolean; contradicted: boolean }): HumanJudgeLabel | "conflict" {
  if (result.supported && !result.contradicted) return "supported";
  if (!result.supported && result.contradicted) return "contradicted";
  if (!result.supported && !result.contradicted) return "unsupported";
  return "conflict";
}

export async function judgeProposition(router: Router, input: { proposition: string; spans: readonly JudgeSpan[] }): Promise<PropositionJudgement> {
  const reply = await completeRole(router, "llm", {
    messages: [
      {
        role: "system",
        content: "Judge one proposition against the quoted spans only. Do not use outside knowledge. Reply with one JSON object. No tools.",
      },
      {
        role: "user",
        content: JSON.stringify({ proposition: input.proposition, spans: input.spans.map((span) => span.quote) }),
      },
    ],
    schema: jsonSchema(PropositionJudgeSchema),
    schemaName: "proposition_judge",
    maxTokens: 800,
    temperature: 0,
  });
  return PropositionJudgeSchema.parse(readJson(reply));
}

export async function judgeStyle(router: Router, input: { question: string; answer: string; subjectName: string }): Promise<StyleJudgement> {
  const reply = await completeRole(router, "llm", {
    messages: [
      {
        role: "system",
        content: "Score the spoken style of one answer. Do not add facts. Reply with one JSON object. No tools.",
      },
      {
        role: "user",
        content: JSON.stringify(input),
      },
    ],
    schema: jsonSchema(StyleJudgeSchema),
    schemaName: "style_judge",
    maxTokens: 800,
    temperature: 0,
  });
  return StyleJudgeSchema.parse(readJson(reply));
}

/** Run the 20 hand-labelled propositions. Agreement is an automated proxy. */
export async function scoreCalibration(router: Router): Promise<RatioMetric> {
  let numerator = 0;
  for (const row of CALIBRATION) {
    const judged = await judgeProposition(router, { proposition: row.proposition, spans: [{ quote: row.quote }] });
    if (judgeLabel(judged) === row.label) numerator += 1;
  }
  const denominator = CALIBRATION.length;
  if (denominator === 0) return notMeasured("calibration set is empty");
  return {
    status: "measured",
    value: numerator / denominator,
    numerator,
    denominator,
    wilson95: wilson95(numerator, denominator),
  };
}

export const JUDGE_PROXY_NOTE = PROXY;

function readJson(reply: Reply): unknown {
  if (reply.json !== undefined) return reply.json;
  return JSON.parse(reply.text);
}

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const value: unknown = schema.toJSONSchema({ target: "draft-07" });
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("judge schema is not an object");
  }
  return value as Record<string, unknown>;
}
