/**
 * Role plans inherited from Prophet (NIM.md §2 "Role plans"): `slm` for bounded structured work with thinking off,
 * `llm` for long reasoning with thinking on. Each role tries providers in order (NIM, then OpenRouter free, then Gemini)
 * and moves to the next provider only when the current one is unconfigured, exhausted or cannot satisfy the schema.
 */
import type { Router } from "./client";
import { Exhausted, NotConfigured, RouterError, SchemaViolation } from "./errors";
import type { CompleteOptions, Reply } from "./types";

export interface ProviderLeg {
  provider: string;
  chain: readonly string[];
  /** Gemini 3 cannot turn reasoning fully off; "minimal" is the floor. */
  reasoningEffort?: CompleteOptions["reasoningEffort"];
}

export interface RolePlan {
  thinking: boolean;
  maxOutputTokens: number;
  legs: readonly ProviderLeg[];
  /** When the first leg has not answered by then, the second leg starts too. The first valid reply wins. */
  hedgeMs?: number;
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
  // Answer roles: ADR 0006 amendment 2026-12-01, measured in research_notes/answer-latency/REPORT.md.
  answer_plan: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 1_000,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      // GLM first: NIM-only A/B 2026-12-11 (20 pressure items each) covered EN 12/20 vs 9/20 and VI 13/20 vs 4/20 against lightning,
      // judge-unsupported 0; lightning stays as the fallback.
      { provider: "nim", chain: ["z-ai/glm-5.3-flash", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-bolt-e4b", "nvidia/nemotron-3.5-super-vl-120b-a12b"] },
      // Not hedged: tried only when both fast legs have failed, so a refused or rate-limited key pair still gets a plan.
      { provider: "openrouter", chain: OPENROUTER_FREE },
    ],
  },
  answer_verify: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 700,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "poolside/laguna-xs-2.1"] },
    ],
  },
  // No hedge: the first reply wins a race, and NIM style lines almost always fail the drift check.
  answer_style: {
    thinking: false,
    maxOutputTokens: 16_384,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash", "gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b"] },
    ],
  },
} as const satisfies Record<string, RolePlan>;

export type RoleName = keyof typeof ROLE_PLANS;

/** Posthumous pipeline tasks mapped onto role plans. */
export const TASK_ROLES = {
  claim_extraction: "slm",
  answer_planning: "answer_plan",
  title: "slm",
  claim_verification: "answer_verify",
  answer_relevance: "answer_verify",
  turn_triage: "answer_verify",
  style_composition: "answer_style",
} as const satisfies Record<string, RoleName>;

export type TaskName = keyof typeof TASK_ROLES;

export type RoleCallOptions = Omit<CompleteOptions, "chain" | "provider" | "thinking" | "role"> & {
  maxTokens?: number;
  /**
   * Hedged roles only. A reply from the hedge leg that this returns false for is held back while the first leg is still
   * running; it is used only when the first leg fails or the caller's signal aborts. The first leg's reply always wins.
   */
  prefer?: (reply: Reply) => boolean;
};

export class RoleExhausted extends RouterError {
  constructor(message: unknown, readonly causes: { provider: string; error: string }[]) {
    super(message);
    this.name = "RoleExhausted";
  }
}

function failsOver(e: unknown): boolean {
  return e instanceof NotConfigured || e instanceof Exhausted || e instanceof SchemaViolation;
}

type Cause = { provider: string; error: string };

function callLeg(router: Router, role: RoleName, plan: RolePlan, leg: ProviderLeg, opts: RoleCallOptions, signal: AbortSignal | undefined): Promise<Reply> {
  const { prefer: _prefer, ...callOpts } = opts;
  return router.complete({
    ...callOpts,
    role,
    provider: leg.provider,
    chain: [...leg.chain],
    thinking: plan.thinking,
    maxTokens: Math.min(opts.maxTokens ?? plan.maxOutputTokens, plan.maxOutputTokens),
    ...(leg.reasoningEffort ? { reasoningEffort: leg.reasoningEffort } : {}),
    ...(signal ? { signal } : {}),
  });
}

/** First valid reply from legs 0 and 1, or null when both fail over. The loser is cancelled. */
async function hedged(router: Router, role: RoleName, plan: RolePlan, hedgeMs: number, opts: RoleCallOptions, causes: Cause[]): Promise<Reply | null> {
  const legs: [ProviderLeg, ProviderLeg] = [plan.legs[0]!, plan.legs[1]!];
  const controllers = [new AbortController(), new AbortController()];
  let held: Reply | null = null;
  let settleHeld: (() => void) | null = null;
  const cancelAll = () => controllers.forEach((c) => c.abort());
  const onAbort = () => {
    // The caller's deadline passed. A held reply is better than none.
    if (held && settleHeld) settleHeld();
    cancelAll();
  };
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<Reply | null>((resolve, reject) => {
      let settled = false;
      let pending = 0;
      let secondStarted = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };
      settleHeld = () => finish(() => resolve(held));
      const run = (idx: 0 | 1) => {
        pending++;
        callLeg(router, role, plan, legs[idx], opts, controllers[idx]!.signal).then(
          (reply) => {
            pending--;
            if (idx === 1 && opts.prefer && !opts.prefer(reply)) {
              held = reply;
              // The first leg is gone (it failed over earlier), so nothing else can improve on this reply.
              if (pending === 0) finish(() => resolve(held));
              return;
            }
            finish(() => resolve(reply));
          },
          (e: unknown) => {
            pending--;
            if (settled) return;
            if (!failsOver(e)) {
              if (held && opts.signal?.aborted) return finish(() => resolve(held));
              return finish(() => reject(e));
            }
            causes.push({ provider: legs[idx].provider, error: (e as Error).name });
            if (idx === 0) startSecond();
            if (pending === 0) finish(() => resolve(held));
          },
        );
      };
      const startSecond = () => {
        if (secondStarted || settled || opts.signal?.aborted) return;
        secondStarted = true;
        clearTimeout(timer);
        run(1);
      };
      if (opts.signal?.aborted) return resolve(null);
      run(0);
      timer = setTimeout(startSecond, hedgeMs);
    });
  } finally {
    clearTimeout(timer);
    cancelAll();
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

export async function completeRole(router: Router, role: RoleName, opts: RoleCallOptions, plans: Record<RoleName, RolePlan> = ROLE_PLANS): Promise<Reply> {
  const plan = plans[role];
  const causes: Cause[] = [];
  let rest = plan.legs;
  if (plan.hedgeMs !== undefined && plan.legs.length >= 2) {
    const reply = await hedged(router, role, plan, plan.hedgeMs, opts, causes);
    if (reply) return reply;
    rest = plan.legs.slice(2);
  }
  for (const leg of rest) {
    if (opts.signal?.aborted) break;
    try {
      return await callLeg(router, role, plan, leg, opts, opts.signal);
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
