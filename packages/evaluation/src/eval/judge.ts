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

/**
 * An attribution label ('From "<title>":', 'In "<title>", a cousin wrote:' and its Vietnamese form) names the cited
 * source and is shown beside the citation. It is provenance, not a claim, so it is not judged. Owner decision, 2026-12-03.
 */
export const PROPOSITION_JUDGE_PROMPT =
  "Judge one proposition against the quoted spans only. Do not use outside knowledge. A leading attribution label that names the source story, such as From \"<title>\":, In \"<title>\", a relation wrote:, or the Vietnamese Trong \"<title>\": and Trong \"<title>\", người <relation> viết:, is provenance shown beside the citation and is not a claim: judge only the content that follows it. Reply with one JSON object. No tools.";

/**
 * The attribution label is a template (`attributeLine` in packages/answer/src/frames.ts) that names the cited source. The
 * judge prompt says not to judge it, but a model sometimes judged it anyway (xl-15, v13 runs 2 and 3, v14 run 1: the span was
 * the signature and the label named the story). The decision of 2026-12-03 is now applied in code. Only the exact template
 * forms, directly followed by the opening quote of the quoted remainder, are removed.
 */
const ATTRIBUTION_LABEL =
  /^(?:Trong "[^"]*"(?:, người [^:"]+ viết)?|Người [^:"]+ viết|Một ghi chú trong gia đình ghi|In "[^"]*", an? [^:"]+ wrote|An? [^:"]+ wrote|From "[^"]*"|A family note says): (?=")/u;

export function stripAttributionLabel(proposition: string): string {
  const rest = proposition.replace(ATTRIBUTION_LABEL, "");
  return rest.length > 2 ? rest : proposition;
}

export async function judgeProposition(router: Router, input: { proposition: string; spans: readonly JudgeSpan[] }): Promise<PropositionJudgement> {
  const reply = await completeRole(router, "llm", {
    messages: [
      {
        role: "system",
        content: PROPOSITION_JUDGE_PROMPT,
      },
      {
        role: "user",
        content: JSON.stringify({ proposition: stripAttributionLabel(input.proposition), spans: input.spans.map((span) => span.quote) }),
      },
    ],
    schema: jsonSchema(PropositionJudgeSchema),
    schemaName: "proposition_judge",
    maxTokens: 800,
    temperature: 0,
  });
  return PropositionJudgeSchema.parse(readJson(reply));
}

/** Pinned with `fixtures/eval/judge/naturalness-rubric.md`; bump both together. */
export const STYLE_JUDGE_RUBRIC_VERSION = "1";

const STYLE_JUDGE_PROMPT = [
  `Score the spoken style of one answer (rubric version ${STYLE_JUDGE_RUBRIC_VERSION}). You see no evidence, so do not judge facts and do not add any.`,
  "Scores are 1 to 5. soundsSpoken: 5 could be said aloud as written, 1 reads as a document or list. inCharacter: 5 plain voice that fits the subject, quotes kept, no invented traits; 3 generic; 1 mimicry or parody. warmth: 5 warm and measured, matching the moment; 3 neutral; 1 cold or falsely cheerful.",
  "tooLong is true when a plain answer runs past about 45 words or a sentence past 35 words. robotic is true for the same opener on consecutive sentences, a filler phrase in more than one sentence, list-reading, or stacked hedging.",
  "Reply with one JSON object. No tools.",
].join(" ");

export async function judgeStyle(router: Router, input: { question: string; answer: string; subjectName: string }): Promise<StyleJudgement> {
  const reply = await completeRole(router, "llm", {
    messages: [
      {
        role: "system",
        content: STYLE_JUDGE_PROMPT,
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
