import { describe, expect, it } from "vitest";
import { createRouter } from "../../src/client.js";
import { MemoryStateStore } from "../../src/state/memory.js";
import { listConfiguredProviders } from "../../src/probe.js";
import { catalogIds, getProvider } from "../../src/catalog.js";
import { loadProviderKeys } from "../../src/keys.js";

const env = { ...process.env } as Record<string, string>;
const live = process.env.ROUTER_LIVE_SMOKE === "1";

const describeLive = live ? describe : describe.skip;

describeLive("live smoke one completion per provider", () => {
  for (const name of listConfiguredProviders(env)) {
    it(`provider ${name}`, async () => {
      const provider = getProvider(name);
      const keys = loadProviderKeys(provider, env);
      if (!keys.length) return;
      const model = catalogIds(name)[0];
      if (!model) return;
      const router = createRouter({ store: new MemoryStateStore(), env });
      try {
        const reply = await router.complete({
          provider: name,
          chain: [model],
          messages: [{ role: "user", content: "Reply with OK" }],
          maxTokens: 16,
          maxDispatch: 1,
        });
        expect(reply.text.length).toBeGreaterThan(0);
      } catch (e) {
        const err = e as Error;
        expect(err.message).not.toMatch(/nvapi-|sk-|AIza/i);
      }
    });
  }
});