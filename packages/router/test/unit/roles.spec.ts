import { describe, expect, it } from "vitest";
import { Exhausted, NotConfigured, RouterError, SchemaViolation } from "../../src/errors";
import { ROLE_PLANS, RoleExhausted, TASK_ROLES, completeRole, type RoleName, type RolePlan } from "../../src/roles";
import { CATALOG, PROVIDERS } from "../../src/catalog";
import type { Router } from "../../src/client";
import type { CompleteOptions, Reply } from "../../src/types";

function mockRouter(behaviour: Record<string, () => Reply | Error>) {
  const calls: CompleteOptions[] = [];
  const router: Router = {
    async complete(opts) {
      calls.push(opts);
      const r = behaviour[opts.provider!]?.() ?? new Exhausted("no behaviour");
      if (r instanceof Error) throw r;
      return r;
    },
    // eslint-disable-next-line require-yield
    async *stream() { throw new Error("not used"); },
  };
  return { router, calls };
}
const reply = (provider: string): Reply => ({ text: "{}", model: "m", provider, keyFp: "k", finishReason: "stop", usage: {}, attempts: [], elapsedMs: 1, ttftMs: 1 });
const msg = { messages: [{ role: "user", content: "x" }] };

describe("role plans (Prophet NIM.md §2)", () => {
  it("every chained model is in the catalog under its leg's provider", () => {
    for (const plan of Object.values(ROLE_PLANS)) {
      for (const leg of plan.legs) {
        expect(PROVIDERS[leg.provider]).toBeDefined();
        for (const id of leg.chain) expect(CATALOG.find((m) => m.id === id)?.provider).toBe(leg.provider);
      }
    }
  });

  it("NIM leads both roles; slm thinks off, llm thinks on", () => {
    expect(ROLE_PLANS.slm.legs[0].provider).toBe("nim");
    expect(ROLE_PLANS.llm.legs[0].provider).toBe("nim");
    expect(ROLE_PLANS.slm.thinking).toBe(false);
    expect(ROLE_PLANS.llm.thinking).toBe(true);
  });

  it("answer tasks use the answer roles: Gemini first at minimal reasoning, NIM second", () => {
    expect(TASK_ROLES).toMatchObject({ answer_planning: "answer_plan", claim_verification: "answer_verify", style_composition: "answer_style" });
    for (const role of ["answer_plan", "answer_verify", "answer_relevance", "answer_style"] as const) {
      expect(ROLE_PLANS[role].thinking).toBe(false);
      expect(ROLE_PLANS[role].legs[0]).toMatchObject({ provider: "gemini", reasoningEffort: "minimal" });
      expect(ROLE_PLANS[role].legs[1]!.provider).toBe("nim");
    }
    expect(ROLE_PLANS.answer_style).not.toHaveProperty("hedgeMs");
    // Relevance keeps its own NIM chain, led by the model that reads diacritic-less Vietnamese (probe 2026-12-17).
    expect(TASK_ROLES.answer_relevance).toBe("answer_relevance");
    expect(ROLE_PLANS.answer_relevance.legs[1]!.chain[0]).toBe("qwen/qwen4-35b-a3b");
    expect(ROLE_PLANS.answer_relevance.hedgeMs).toBe(ROLE_PLANS.answer_verify.hedgeMs);
    expect(TASK_ROLES.turn_triage).toBe("turn_triage");
    // Laguna passed 12 and lightning 9 of 30 wrong claims (bench 2026-12-24).
    expect(ROLE_PLANS.answer_verify.legs.flatMap((leg) => leg.chain).join(" ")).not.toMatch(/lightning|laguna/);
    // Lightning missed 6 of 30 distress messages (bench 2026-12-24), so no leg of the triage may use it.
    expect(ROLE_PLANS.turn_triage.legs.flatMap((leg) => leg.chain).join(" ")).not.toMatch(/lightning/);
  });

  it("gives the second look after an abstention a fast model other than the first planner", () => {
    expect(TASK_ROLES.answer_recheck).toBe("answer_recheck");
    const nim = ROLE_PLANS.answer_recheck.legs.filter((leg) => leg.provider === "nim");
    expect(nim[0]!.chain[0]).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(nim[1]!.chain[0]).toBe("z-ai/glm-5.3-flash");
    expect(ROLE_PLANS.answer_plan.legs[1]!.chain[0]).toBe("z-ai/glm-5.3-flash");
    expect(ROLE_PLANS.answer_recheck.thinking).toBe(false);
  });

  it("answers from the first provider and passes the role's thinking flag and cap", async () => {
    const { router, calls } = mockRouter({ nim: () => reply("nim") });
    const r = await completeRole(router, "llm", { ...msg, maxTokens: 999_999 });
    expect(r.provider).toBe("nim");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.thinking).toBe(true);
    expect(calls[0]!.maxTokens).toBe(32_768);
  });

  it("fails over on NotConfigured, Exhausted and SchemaViolation, in leg order", async () => {
    const { router, calls } = mockRouter({
      nim: () => new Exhausted("all keys cooling"),
      openrouter: () => new SchemaViolation("bad json"),
      gemini: () => reply("gemini"),
    });
    expect((await completeRole(router, "slm", msg)).provider).toBe("gemini");
    expect(calls.map((c) => c.provider)).toEqual(["nim", "openrouter", "gemini"]);
  });

  it("does not fail over on other errors (no silent provider hopping on bugs)", async () => {
    const { router, calls } = mockRouter({ nim: () => new TypeError("bug") });
    await expect(completeRole(router, "slm", msg)).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(1);
  });

  it("reports every cause when all legs fail, without key material", async () => {
    const { router } = mockRouter({ nim: () => new NotConfigured("no key"), openrouter: () => new Exhausted("x"), gemini: () => new Exhausted("y") });
    const err = await completeRole(router, "slm", msg).catch((e) => e);
    expect(err).toBeInstanceOf(RoleExhausted);
    expect(err.causes.map((c: { provider: string }) => c.provider)).toEqual(["nim", "openrouter", "gemini"]);
  });

  it("stops before the next leg once the caller aborts", async () => {
    const ac = new AbortController();
    const { router, calls } = mockRouter({ nim: () => { ac.abort(); return new Exhausted("x"); } });
    await expect(completeRole(router, "slm", { ...msg, signal: ac.signal })).rejects.toBeInstanceOf(RoleExhausted);
    expect(calls).toHaveLength(1);
  });
});

type LegScript = { ms: number; result: Reply | Error };

/** Test router whose providers answer after a delay and honour the per-call abort signal. */
function delayedRouter(script: Record<string, LegScript>) {
  const started: string[] = [];
  const cancelled: string[] = [];
  const efforts: Record<string, string | undefined> = {};
  const router: Router = {
    complete(opts) {
      // A leg scripted as provider/model (two NIM legs on different models) is told apart by its first model.
      const byModel = `${opts.provider!}/${opts.chain?.[0] ?? ""}`;
      const provider = script[byModel] ? byModel : opts.provider!;
      started.push(provider);
      efforts[provider] = opts.reasoningEffort;
      const step = script[provider] ?? { ms: 0, result: new Exhausted("no script") };
      return new Promise<Reply>((resolve, reject) => {
        let done = false;
        const t = setTimeout(() => {
          done = true;
          if (step.result instanceof Error) reject(step.result);
          else resolve(step.result);
        }, step.ms);
        opts.signal?.addEventListener("abort", () => {
          if (done) return;
          done = true;
          clearTimeout(t);
          cancelled.push(provider);
          reject(new RouterError("aborted"));
        });
      });
    },
    // eslint-disable-next-line require-yield
    async *stream() { throw new Error("not used"); },
  };
  return { router, started, cancelled, efforts };
}

const hedgePlan = (hedgeMs: number): Record<RoleName, RolePlan> => ({
  ...ROLE_PLANS,
  answer_plan: {
    thinking: false,
    maxOutputTokens: 100,
    hedgeMs,
    legs: [
      { provider: "gemini", chain: ["gemini-3.5-flash-lite"], reasoningEffort: "minimal" },
      { provider: "nim", chain: ["nvidia/nemotron-3.5-lightning-30b-a3b"] },
      { provider: "openrouter", chain: ["nvidia/nemotron-3.5-super-vl:free"] },
    ],
  },
});

describe("hedged answer roles", () => {
  it("a fast first leg answers alone", async () => {
    const { router, started } = delayedRouter({ gemini: { ms: 5, result: reply("gemini") } });
    expect((await completeRole(router, "answer_plan", msg, hedgePlan(50))).provider).toBe("gemini");
    expect(started).toEqual(["gemini"]);
  });

  it("a slow first leg starts the second at the hedge time; the first reply wins and the loser is cancelled", async () => {
    const { router, started, cancelled, efforts } = delayedRouter({
      gemini: { ms: 200, result: reply("gemini") },
      nim: { ms: 10, result: reply("nim") },
    });
    expect((await completeRole(router, "answer_plan", msg, hedgePlan(20))).provider).toBe("nim");
    expect(started).toEqual(["gemini", "nim"]);
    expect(cancelled).toEqual(["gemini"]);
    expect(efforts).toEqual({ gemini: "minimal", nim: undefined });
  });

  it("a first-leg failover starts the second leg at once", async () => {
    const t0 = Date.now();
    const { router, started } = delayedRouter({
      gemini: { ms: 1, result: new Exhausted("429") },
      nim: { ms: 1, result: reply("nim") },
    });
    expect((await completeRole(router, "answer_plan", msg, hedgePlan(5_000))).provider).toBe("nim");
    expect(started).toEqual(["gemini", "nim"]);
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it("when both hedged legs fail over, the remaining legs run in order", async () => {
    const { router, started } = delayedRouter({
      gemini: { ms: 30, result: new SchemaViolation("bad") },
      nim: { ms: 5, result: new Exhausted("busy") },
      openrouter: { ms: 1, result: reply("openrouter") },
    });
    expect((await completeRole(router, "answer_plan", msg, hedgePlan(10))).provider).toBe("openrouter");
    expect(started).toEqual(["gemini", "nim", "openrouter"]);
  });

  it("a non-failover error rejects at once and cancels the other leg", async () => {
    const { router, cancelled } = delayedRouter({
      gemini: { ms: 100, result: reply("gemini") },
      nim: { ms: 5, result: new TypeError("bug") },
    });
    await expect(completeRole(router, "answer_plan", msg, hedgePlan(10))).rejects.toBeInstanceOf(TypeError);
    expect(cancelled).toEqual(["gemini"]);
  });

  it("a caller abort cancels both legs and starts no more", async () => {
    const ac = new AbortController();
    const { router, started, cancelled } = delayedRouter({
      gemini: { ms: 200, result: reply("gemini") },
      nim: { ms: 200, result: reply("nim") },
    });
    setTimeout(() => ac.abort(), 30);
    await expect(completeRole(router, "answer_plan", { ...msg, signal: ac.signal }, hedgePlan(10))).rejects.toBeInstanceOf(RouterError);
    expect(started).toEqual(["gemini", "nim"]);
    expect(cancelled.sort()).toEqual(["gemini", "nim"]);
  });

  describe("rescue leg", () => {
    const rescuePlan = (hedgeMs: number, rescueMs: number): Record<RoleName, RolePlan> => ({
      ...ROLE_PLANS,
      answer_plan: {
        thinking: false,
        maxOutputTokens: 100,
        hedgeMs,
        rescueMs,
        legs: [
          { provider: "gemini", chain: ["gemini-3.5-flash-lite"] },
          { provider: "nim", chain: ["z-ai/glm-5.3-flash"] },
          { provider: "nim", chain: ["nvidia/nemotron-3.5-lightning-30b-a3b"] },
          { provider: "openrouter", chain: ["nvidia/nemotron-3.5-super-vl:free"] },
        ],
      },
    });
    const preferFirst = { ...msg, prefer: (x: Reply) => x.provider === "gemini" };
    const GLM = "nim/z-ai/glm-5.3-flash";
    const LIGHT = "nim/nvidia/nemotron-3.5-lightning-30b-a3b";

    it("prefers the second leg's later reply over the rescue's earlier one once the first leg has failed", async () => {
      const { router, started } = delayedRouter({
        gemini: { ms: 1, result: new Exhausted("429") },
        [GLM]: { ms: 80, result: reply("glm") },
        [LIGHT]: { ms: 5, result: reply("lightning") },
      });
      const r = await completeRole(router, "answer_plan", preferFirst, rescuePlan(1_000, 20));
      expect(r.provider).toBe("glm");
      expect(started).toEqual(["gemini", GLM, LIGHT]);
    });

    it("uses the held rescue reply when the caller's deadline passes before the second leg answers", async () => {
      const ac = new AbortController();
      const { router } = delayedRouter({
        gemini: { ms: 1, result: new Exhausted("429") },
        [GLM]: { ms: 500, result: reply("glm") },
        [LIGHT]: { ms: 5, result: reply("lightning") },
      });
      setTimeout(() => ac.abort(), 80);
      const r = await completeRole(router, "answer_plan", { ...preferFirst, signal: ac.signal }, rescuePlan(1_000, 20));
      expect(r.provider).toBe("lightning");
    });

    it("starts the rescue with the second leg when the first leg has failed, not after the rescue wait", async () => {
      const ac = new AbortController();
      const { router } = delayedRouter({
        gemini: { ms: 1, result: new Exhausted("429") },
        [GLM]: { ms: 500, result: reply("glm") },
        [LIGHT]: { ms: 5, result: reply("lightning") },
      });
      setTimeout(() => ac.abort(), 80);
      const r = await completeRole(router, "answer_plan", { ...preferFirst, signal: ac.signal }, rescuePlan(1_000, 5_000));
      expect(r.provider).toBe("lightning");
    });

    it("holds a rescue reply only as long as holdMs, while a turn with no reply may still use the whole deadline", async () => {
      const slow = (glmMs: number, lightMs: number) => delayedRouter({
        gemini: { ms: 1, result: new Exhausted("429") },
        [GLM]: { ms: glmMs, result: reply("glm") },
        [LIGHT]: { ms: lightMs, result: reply("lightning") },
      });
      const ask = async (glmMs: number, lightMs: number) => {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 600);
        const t0 = Date.now();
        const r = await completeRole(slow(glmMs, lightMs).router, "answer_plan", { ...preferFirst, holdMs: 100, signal: ac.signal }, rescuePlan(1_000, 5_000));
        clearTimeout(timer);
        return { from: r.provider, ms: Date.now() - t0 };
      };
      const ready = await ask(2_000, 5);
      expect(ready.from).toBe("lightning");
      expect(ready.ms).toBeGreaterThanOrEqual(95);
      expect(ready.ms).toBeLessThan(400);
      const late = await ask(2_000, 200);
      expect(late.from).toBe("lightning");
      expect(late.ms).toBeLessThan(500);
      expect((await ask(40, 5)).from).toBe("glm");
    });

    it("keeps waiting past the hold for a better leg when the held reply says so, and still uses it at the deadline", async () => {
      const ask = async (glmMs: number) => {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 400);
        const { router } = delayedRouter({
          gemini: { ms: 1, result: new Exhausted("429") },
          [GLM]: { ms: glmMs, result: reply("glm") },
          [LIGHT]: { ms: 5, result: reply("lightning") },
        });
        const r = await completeRole(router, "answer_plan", { ...preferFirst, holdMs: 60, holdOn: (held) => held.provider === "lightning", signal: ac.signal }, rescuePlan(1_000, 5_000));
        clearTimeout(timer);
        return r.provider;
      };
      expect(await ask(200)).toBe("glm");
      expect(await ask(3_000)).toBe("lightning");
    });

    it("takes the rescue reply at once when the legs above it have failed", async () => {
      const t0 = Date.now();
      const { router, started } = delayedRouter({
        gemini: { ms: 1, result: new Exhausted("429") },
        [GLM]: { ms: 3, result: new Exhausted("busy") },
        [LIGHT]: { ms: 3, result: reply("lightning") },
      });
      const r = await completeRole(router, "answer_plan", preferFirst, rescuePlan(1_000, 5_000));
      expect(r.provider).toBe("lightning");
      expect(started).toEqual(["gemini", GLM, LIGHT]);
      expect(Date.now() - t0).toBeLessThan(1_000);
    });

    it("never starts the rescue when the first leg answers in time", async () => {
      const { router, started } = delayedRouter({
        gemini: { ms: 5, result: reply("gemini") },
        [GLM]: { ms: 5, result: reply("glm") },
        [LIGHT]: { ms: 5, result: reply("lightning") },
      });
      expect((await completeRole(router, "answer_plan", preferFirst, rescuePlan(50, 50))).provider).toBe("gemini");
      expect(started).toEqual(["gemini"]);
    });

    it("after all three hedged legs fail, the fourth leg runs", async () => {
      const { router, started } = delayedRouter({
        gemini: { ms: 1, result: new Exhausted("429") },
        [GLM]: { ms: 1, result: new Exhausted("busy") },
        [LIGHT]: { ms: 1, result: new Exhausted("busy") },
        openrouter: { ms: 1, result: reply("openrouter") },
      });
      expect((await completeRole(router, "answer_plan", preferFirst, rescuePlan(1_000, 1_000))).provider).toBe("openrouter");
      expect(started).toEqual(["gemini", GLM, LIGHT, "openrouter"]);
    });
  });

  describe("prefer", () => {
    it("holds back a hedge reply that fails the check and takes the first leg's reply", async () => {
      const { router, cancelled } = delayedRouter({
        gemini: { ms: 80, result: reply("gemini") },
        nim: { ms: 5, result: reply("nim") },
      });
      const r = await completeRole(router, "answer_plan", { ...msg, prefer: (x) => x.provider === "gemini" }, hedgePlan(10));
      expect(r.provider).toBe("gemini");
      expect(cancelled).toEqual([]);
    });

    it("takes a hedge reply that passes the check at once", async () => {
      const { router, cancelled } = delayedRouter({
        gemini: { ms: 200, result: reply("gemini") },
        nim: { ms: 5, result: reply("nim") },
      });
      const r = await completeRole(router, "answer_plan", { ...msg, prefer: () => true }, hedgePlan(10));
      expect(r.provider).toBe("nim");
      expect(cancelled).toEqual(["gemini"]);
    });

    it("uses the held reply when the first leg fails over", async () => {
      const { router } = delayedRouter({
        gemini: { ms: 60, result: new Exhausted("429") },
        nim: { ms: 5, result: reply("nim") },
      });
      const r = await completeRole(router, "answer_plan", { ...msg, prefer: () => false }, hedgePlan(10));
      expect(r.provider).toBe("nim");
    });

    it("uses the held reply when the caller's deadline passes first", async () => {
      const ac = new AbortController();
      const { router } = delayedRouter({
        gemini: { ms: 500, result: reply("gemini") },
        nim: { ms: 5, result: reply("nim") },
      });
      setTimeout(() => ac.abort(), 60);
      const r = await completeRole(router, "answer_plan", { ...msg, prefer: () => false, signal: ac.signal }, hedgePlan(10));
      expect(r.provider).toBe("nim");
    });
  });
});
