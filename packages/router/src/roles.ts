/**
 * Role plans inherited from Prophet (NIM.md §2 "Role plans"): `slm` for bounded structured work with thinking off,
 * `llm` for long reasoning with thinking on. Each role tries providers in order (NIM, then OpenRouter free, then Gemini)
 * and moves to the next provider only when the current one is unconfigured, exhausted or cannot satisfy the schema.
 */
import type { Router } from "./client.js";
import { Exhausted, NotConfigured, RouterError, SchemaViolation } from "./errors.js";
import type { CompleteOptions, Reply } from "./types.js";

export interface ProviderLeg {
  provider: string;
  chain: readonly string[];
}

export interface RolePlan {
  thinking: boolean;
  maxOutputTokens: number;
  legs: readonly ProviderLeg[];
}

const OPENROUTER_FREE = [
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
] as const;

export const ROLE_PLANS = {
  slm: {
    thinking: false,
    maxOutputTokens: 16_384,
    legs: [
      { provider: "nim", chain: ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-super-vl-120b-a12b", "poolside/laguna-xs-2.1", "z-ai/glm-5.3-flash"] },
      { provider: "openrouter", chain: OPENROUTER_FREE },
      { provider: "gemini", chain: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"] },
    ],
  },
  llm: {
    thinking: true,
    maxOutputTokens: 32_768,
    legs: [
      { provider: "nim", chain: ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "nvidia/nemotron-3.5-super-vl-120b-a12b", "z-ai/glm-5.3-flash"] },
      { provider: "openrouter", chain: OPENROUTER_FREE },
      { provider: "gemini", chain: ["gemini-3.5-flash", "gemini-3.5-flash-lite"] },
    ],
  },
} as const satisfies Record<string, RolePlan>;

export type RoleName = keyof typeof ROLE_PLANS;

/** Posthumous pipeline tasks mapped onto the two Prophet roles. */
export const TASK_ROLES = {
  claim_extraction: "slm",
  answer_planning: "slm",
  title: "slm",
  claim_verification: "llm",
  style_composition: "llm",
} as const satisfies Record<string, RoleName>;

export type TaskName = keyof typeof TASK_ROLES;

export type RoleCallOptions = Omit<CompleteOptions, "chain" | "provider" | "thinking" | "role"> & { maxTokens?: number };

export class RoleExhausted extends RouterError {
  constructor(message: unknown, readonly causes: { provider: string; error: string }[]) {
    super(message);
    this.name = "RoleExhausted";
  }
}

function failsOver(e: unknown): boolean {
  return e instanceof NotConfigured || e instanceof Exhausted || e instanceof SchemaViolation;
}

export async function completeRole(router: Router, role: RoleName, opts: RoleCallOptions, plans: Record<RoleName, RolePlan> = ROLE_PLANS): Promise<Reply> {
  const plan = plans[role];
  const causes: { provider: string; error: string }[] = [];
  for (const leg of plan.legs) {
    if (opts.signal?.aborted) break;
    try {
      return await router.complete({
        ...opts,
        role,
        provider: leg.provider,
        chain: [...leg.chain],
        thinking: plan.thinking,
        maxTokens: Math.min(opts.maxTokens ?? plan.maxOutputTokens, plan.maxOutputTokens),
      });
    } catch (e) {
      if (!failsOver(e)) throw e;
      causes.push({ provider: leg.provider, error: (e as Error).name });
    }
  }
  throw new RoleExhausted(`no provider answered role ${role}`, causes);
}

export function completeTask(router: Router, task: TaskName, opts: RoleCallOptions): Promise<Reply> {
  return completeRole(router, TASK_ROLES[task], opts);
}
