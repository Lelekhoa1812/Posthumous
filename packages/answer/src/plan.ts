import { completeTask, type Router } from "@posthumous/router";
import { AnswerPlanSchema, type AnswerPlan, type EvidencePack } from "./types";
import { PLANNER_PROMPT, PLAN_JSON_SCHEMA, plannerUserText } from "./prompts";
import { readModelJson } from "./model-json";
import { withDeadline } from "./deadline";

export type PlanAttempt = {
  plan: AnswerPlan | null;
  provider: string | null;
  model: string | null;
};

export type PlanFailure = { id: string; failures: string[] };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Light shape repair only. Facts are still checked by the verifier. */
export function coercePlan(value: unknown): unknown {
  const record = asRecord(value);
  if (!record) return value;
  const propositions = Array.isArray(record.propositions) ? record.propositions : [];
  return {
    outcome: record.outcome,
    clipUnitId: typeof record.clipUnitId === "string" && record.clipUnitId.length > 0 ? record.clipUnitId : null,
    propositions: propositions.map((item, index) => {
      const prop = asRecord(item);
      if (!prop) return item;
      const rawId = typeof prop.id === "string" ? prop.id : "";
      const id = /^p\d{1,2}$/.test(rawId) ? rawId : `p${index + 1}`;
      const support = Array.isArray(prop.support) ? prop.support : [];
      return {
        id,
        text: typeof prop.text === "string" ? prop.text : "",
        kind: prop.kind,
        support: support.map((entry) => {
          const quote = asRecord(entry);
          if (!quote) return entry;
          return {
            unitId: typeof quote.unitId === "string" ? quote.unitId : "",
            quote: typeof quote.quote === "string" ? quote.quote.trim() : "",
          };
        }),
        claimIds: Array.isArray(prop.claimIds) ? prop.claimIds.filter((id) => typeof id === "string") : [],
        directQuote: prop.directQuote === true,
      };
    }),
  };
}

export async function planAnswer(
  router: Router,
  input: { question: string; pack: EvidencePack; failures?: PlanFailure[]; context?: string },
  options: { signal?: AbortSignal; deadlineMs?: number } = {},
): Promise<PlanAttempt> {
  const deadlineMs = options.deadlineMs ?? 2_200;
  try {
    const reply = await withDeadline(deadlineMs, options.signal, (signal) => completeTask(router, "answer_planning", {
      messages: [
        { role: "system", content: PLANNER_PROMPT.text },
        { role: "user", content: plannerUserText(input.question, input.pack, input.failures ?? [], input.context ?? "") },
      ],
      schema: PLAN_JSON_SCHEMA,
      schemaName: "answer_plan",
      maxTokens: 1400,
      temperature: 0,
      deadlineMs,
      signal,
      // The hedge leg is a faster, weaker model. When it abstains or returns nothing usable, the first leg's plan is
      // awaited instead (measured: the hedge leg won most Borman turns and produced most planner abstains).
      prefer: (candidate) => {
        const checked = AnswerPlanSchema.safeParse(coercePlan(readModelJson(candidate)));
        return checked.success && checked.data.outcome !== "ABSTAIN";
      },
    }));
    const parsed = AnswerPlanSchema.safeParse(coercePlan(readModelJson(reply)));
    return { plan: parsed.success ? parsed.data : null, provider: reply.provider, model: reply.model };
  } catch {
    return { plan: null, provider: null, model: null };
  }
}
