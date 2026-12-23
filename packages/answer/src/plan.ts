import { completeTask, type Reply, type Router } from "@posthumous/router";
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

/** An abstaining or unreadable plan. Runs inside the router's timers, so it must not throw. */
function findsNothing(reply: Reply): boolean {
  try {
    const parsed = AnswerPlanSchema.safeParse(coercePlan(readModelJson(reply)));
    return !parsed.success || parsed.data.outcome === "ABSTAIN";
  } catch {
    return true;
  }
}

/**
 * Planner budget, live and in the evals. Owner decision 2026-12-22 (was 5 s, 2026-12-04): with Gemini out of quota and GLM
 * timing out, two of four plans missed 5 s and the turn said the stories could not be searched.
 */
export const PLAN_MS = 8_000;
/** A backup model's plan waits this long for the better model. Only a turn with no plan at all uses the rest of PLAN_MS. */
const PLAN_HOLD_MS = 5_000;

export async function planAnswer(
  router: Router,
  input: { question: string; pack: EvidencePack; failures?: PlanFailure[]; context?: string },
  options: { signal?: AbortSignal; deadlineMs?: number } = {},
): Promise<PlanAttempt> {
  const deadlineMs = options.deadlineMs ?? PLAN_MS;
  // The second look after "nothing here" goes to a different, faster model (roles.ts answer_recheck).
  const task = input.failures?.some((entry) => entry.failures.includes("ABSTAIN_RECHECK")) ? "answer_recheck" : "answer_planning";
  try {
    const reply = await withDeadline(deadlineMs, options.signal, (signal) => completeTask(router, task, {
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
      // The hedge leg is a faster, weaker model. Its plan is held while the first leg is still running and used only if the
      // first leg fails or the hold passes (measured from a US region: letting the hedge win raised unsupported lines
      // from 5 to 14 of about 70 and cost three abstention items).
      prefer: () => false,
      holdMs: PLAN_HOLD_MS,
      // "Nothing in the stories" from the backup is not taken early. Live check 2026-12-22: it abstained every time on a
      // question the first model answered 13 times of 13.
      holdOn: findsNothing,
    }));
    const parsed = AnswerPlanSchema.safeParse(coercePlan(readModelJson(reply)));
    return { plan: parsed.success ? parsed.data : null, provider: reply.provider, model: reply.model };
  } catch {
    return { plan: null, provider: null, model: null };
  }
}
