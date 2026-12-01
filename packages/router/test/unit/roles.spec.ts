import { describe, expect, it } from "vitest";
import { Exhausted, NotConfigured, SchemaViolation } from "../../src/errors.js";
import { ROLE_PLANS, RoleExhausted, TASK_ROLES, completeRole } from "../../src/roles.js";
import { CATALOG, PROVIDERS } from "../../src/catalog.js";
import type { Router } from "../../src/client.js";
import type { CompleteOptions, Reply } from "../../src/types.js";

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
    expect(TASK_ROLES.claim_verification).toBe("llm");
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
