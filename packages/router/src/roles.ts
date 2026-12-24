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
  /**
   * When the second leg has not answered this long after it started, the third leg starts too (at once if the second
   * fails). Replies rank by leg order: a reply the caller does not prefer is held, and a better leg's later reply
   * replaces it, so the third leg is used only when the legs above it failed or the caller's deadline passed.
   */
  rescueMs?: number;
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
    // NIM queue time for GLM varied 1.7 to 19 s for the same 148-token plan (2026-12-11, two keys racing took the same
    // time, so the queue is shared); lightning answered in 1.3 to 2.4 s but plans poorly (see below). The rescue leg starts 2 s after GLM and its plan is
    // held: GLM's plan replaces it whenever GLM answers within the hold (PLAN_HOLD_MS), so the weaker plans are used only
    // when GLM is late.
    rescueMs: 2_000,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      // GLM first: NIM-only A/B 2026-12-11 (20 pressure items each) covered EN 12/20 vs 9/20 and VI 13/20 vs 4/20 against lightning,
      // judge-unsupported 0.
      { provider: "nim", chain: ["z-ai/glm-5.3-flash"] },
      // Rescue leg, used only when GLM misses the plan deadline. Forced-model A/B 2026-12-16 (38 VI pressure items, same set,
      // one model planning every item): GLM covered 19/25 answerable with 1 unsupported proposition; super-vl-120b 15/25 with 3;
      // lightning 3/25 with 4 of 12. Lightning plans in v13 runs 2 and 3 (14 and 17 of 242) caused the gate spread.
      { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-bolt-e4b"] },
      // Not hedged: tried only when both fast legs have failed, so a refused or rate-limited key pair still gets a plan.
      { provider: "openrouter", chain: OPENROUTER_FREE },
    ],
  },
  // The second look after the planner finds nothing in a pack that touches the question. A different model leads, so it is
  // a real second reading, and a fast one: 57 such questions on 2026-12-23 with the same hint, nemotron-super found as many
  // as GLM (4 of 8), spoke once where nothing was there, p50 0.9 s against 4.3 s (bench planner-models --recheck).
  answer_recheck: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 1_500,
    rescueMs: 2_000,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b"] },
      { provider: "nim", chain: ["z-ai/glm-5.3-flash"] },
      { provider: "openrouter", chain: OPENROUTER_FREE },
    ],
  },
  // Claim checks, short replies, not-found lines and quote translation. Bench 2026-12-24, NIM only, wrong claims passed:
  // glm 0/29, nemotron-super 3/30, qwen4 3/30, nemotron-lightning 9/30, laguna 12/30. Neither of the last two may check.
  answer_verify: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 700,
    rescueMs: 600,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b"] },
      { provider: "nim", chain: ["z-ai/glm-5.3-flash", "qwen/qwen4-35b-a3b"] },
    ],
  },
  // The relevance check reads a question that may have no Vietnamese diacritics ("Cay chanh phai tuoi" is "Cây chanh phải tưới").
  // Probe 2026-12-17, 4 true and 4 false line cases x 4 samples: gemini-3.5-flash-lite 16/16, qwen/qwen4-35b-a3b 16/16 (p50 0.7 s,
  // max 1.8 s), nemotron-3.5-super-vl 11/16, glm-5.3-flash 12/16, nemotron-3.5-lightning 8/16, nemotron-3-ultra 11/16 (p50 2.5 s).
  // A hedge hands over to NIM after 700 ms, so qwen leads the NIM leg. Other answer_verify tasks keep their own chain.
  // qwen sometimes stalls past the 8 s limit, and a turn with no verdict tells the listener the search failed. Its stand-in
  // was nemotron, which kept 24 of 39 lines that answer another question (bench relevance-models, 2026-12-22); GLM kept 4,
  // qwen 1. GLM is slow, so it starts soon after qwen instead of waiting for it to fail.
  answer_relevance: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 700,
    rescueMs: 600,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["qwen/qwen4-35b-a3b"] },
      { provider: "nim", chain: ["z-ai/glm-5.3-flash"] },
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
  // ADR 0016 phase 3 narrator answer. Flash-lite leads: in the 2026-12-22 bench gemini-3.5-flash timed out or ran out of
  // free quota on 27 of 70 drafts at 4.5 s, and every draft that arrived came from flash-lite. NIM takes over after 2.5 s.
  // Same evening, 22 real answers without Gemini: qwen4 drafts passed 16, nemotron 11, and qwen's read more like a person;
  // qwen is slower and sometimes stalls, so nemotron starts as the rescue and the caller holds its draft for qwen's.
  answer_compose: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 2_500,
    rescueMs: 1_500,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["qwen/qwen4-35b-a3b"] },
      { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b"] },
    ],
  },
  // The second reading of a narrator draft. GLM stands in when qwen stalls, which used to cost the whole draft. Not
  // nemotron: it passed "every Sunday she watered it" from "Water it on Sundays" (bench compose-check, 2026-12-22).
  answer_compose_check: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 700,
    rescueMs: 600,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["qwen/qwen4-35b-a3b"] },
      { provider: "nim", chain: ["z-ai/glm-5.3-flash"] },
    ],
  },
  // The safety triage has its own chain. Bench 2026-12-24, 12 history questions and 10 distress messages x 3, NIM only:
  // nemotron-super-vl 0 false alarms, 0 missed (p90 1.3 s); qwen4 0 and 0 (p90 2.0 s); GLM 0 and 0 (p90 2.2 s);
  // nemotron-lightning 1 false alarm and 6 missed. Lightning must not screen a message for distress.
  turn_triage: {
    thinking: false,
    maxOutputTokens: 16_384,
    hedgeMs: 700,
    rescueMs: 600,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b"] },
      { provider: "nim", chain: ["qwen/qwen4-35b-a3b", "z-ai/glm-5.3-flash"] },
    ],
  },
} as const satisfies Record<string, RolePlan>;

export type RoleName = keyof typeof ROLE_PLANS;

/** Posthumous pipeline tasks mapped onto role plans. */
export const TASK_ROLES = {
  claim_extraction: "slm",
  answer_planning: "answer_plan",
  answer_recheck: "answer_recheck",
  title: "slm",
  claim_verification: "answer_verify",
  answer_relevance: "answer_relevance",
  turn_triage: "turn_triage",
  // Hedged: a stalled Gemini leg hands over to NIM after 700 ms, inside the 2.5 s caption deadline.
  quote_translation: "answer_verify",
  style_composition: "answer_style",
  // ADR 0016: social replies and named gaps. Short, checked by the server, with a fixed line when rejected or late.
  // Hedged: a reading of the turn, not a written reply, so the fast flash-lite leg with a NIM hand-over fits (bench 2026-12-22:
  // answer_style timed out 7 of 14 at 2.5 s).
  social_reply: "answer_verify",
  gap_line: "answer_verify",
  // ADR 0016 phase 3: the narrator answer is written prose, so it uses the style model. Its check reads it with the
  // judge chain that measured best (qwen4 leads the NIM leg), never the model that wrote it: in the 2026-12-22 bench the
  // NIM composer's own model passed two false sentences (a reversed order, a swapped person) out of 43.
  answer_compose: "answer_compose",
  answer_compose_check: "answer_compose_check",
  // Asking back is a judgement about the question first: the judge chain measured better at it than the composer (2026-12-22).
  answer_clarify: "answer_relevance",
} as const satisfies Record<string, RoleName>;

export type TaskName = keyof typeof TASK_ROLES;

export type RoleCallOptions = Omit<CompleteOptions, "chain" | "provider" | "thinking" | "role"> & {
  maxTokens?: number;
  /**
   * Hedged roles only. A reply from the hedge leg that this returns false for is held back while the first leg is still
   * running; it is used only when the first leg fails or the caller's signal aborts. The first leg's reply always wins.
   */
  prefer?: (reply: Reply) => boolean;
  /**
   * Hedged roles only. How long after the call a held reply waits for a better leg. Past it the held reply is used, and a
   * later one is used on arrival. Without it a held reply waits for the whole deadline.
   */
  holdMs?: number;
  /** A held reply this returns true for is not released by holdMs: it waits for a better leg until the deadline. */
  holdOn?: (reply: Reply) => boolean;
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
  const { prefer: _prefer, holdMs: _holdMs, holdOn: _holdOn, ...callOpts } = opts;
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
  const count = plan.rescueMs !== undefined && plan.legs.length >= 3 ? 3 : 2;
  const legs = plan.legs.slice(0, count);
  const controllers = legs.map(() => new AbortController());
  let held: { reply: Reply; idx: number } | null = null;
  let settleHeld: (() => void) | null = null;
  const cancelAll = () => controllers.forEach((c) => c.abort());
  const onAbort = () => {
    // The caller's deadline passed. A held reply is better than none.
    if (held && settleHeld) settleHeld();
    cancelAll();
  };
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  try {
    return await new Promise<Reply | null>((resolve, reject) => {
      let settled = false;
      let pending = 0;
      let holdOver = false;
      const started = new Set<number>();
      const failed = new Set<number>();
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };
      settleHeld = () => finish(() => resolve(held?.reply ?? null));
      // A held reply is final once every leg ranked above it has failed: nothing left can improve on it.
      const settleIfFinal = () => {
        if (held && [...Array(held.idx).keys()].every((idx) => failed.has(idx))) return finish(() => resolve(held!.reply));
        if (pending === 0 && started.size === count) finish(() => resolve(held?.reply ?? null));
      };
      const start = (idx: number) => {
        if (idx >= count || started.has(idx) || settled || opts.signal?.aborted) return;
        started.add(idx);
        pending++;
        if (idx === 1 && count === 3) timers.push(setTimeout(() => start(2), plan.rescueMs));
        callLeg(router, role, plan, legs[idx]!, opts, controllers[idx]!.signal).then(
          (reply) => {
            pending--;
            if (idx > 0 && opts.prefer && !opts.prefer(reply) && !(holdOver && !opts.holdOn?.(reply))) {
              if (!held || idx < held.idx) held = { reply, idx };
              settleIfFinal();
              return;
            }
            finish(() => resolve(reply));
          },
          (e: unknown) => {
            pending--;
            if (settled) return;
            if (!failsOver(e)) {
              if (held && opts.signal?.aborted) return finish(() => resolve(held!.reply));
              return finish(() => reject(e));
            }
            causes.push({ provider: legs[idx]!.provider, error: (e as Error).name });
            failed.add(idx);
            start(idx + 1);
            // With the first leg gone no quick answer is coming, so the rescue does not wait: the caller's deadline is short.
            if (idx === 0) start(count - 1);
            settleIfFinal();
          },
        );
      };
      if (opts.signal?.aborted) return resolve(null);
      start(0);
      timers.push(setTimeout(() => start(1), hedgeMs));
      if (opts.holdMs !== undefined) {
        timers.push(setTimeout(() => {
          holdOver = true;
          if (held && !opts.holdOn?.(held.reply)) finish(() => resolve(held!.reply));
        }, opts.holdMs));
      }
    });
  } finally {
    timers.forEach((timer) => clearTimeout(timer));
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
    rest = plan.legs.slice(plan.rescueMs !== undefined && plan.legs.length >= 3 ? 3 : 2);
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
