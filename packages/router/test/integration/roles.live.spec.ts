import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createRouter } from "../../src/client.js";
import { RedisStateStore } from "../../src/state/redis.js";
import { completeRole } from "../../src/roles.js";

const live = process.env.ROUTER_LIVE_SMOKE === "1";
const env = { ...process.env } as Record<string, string>;

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["claims"],
  properties: {
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "start", "end"],
        properties: { text: { type: "string" }, start: { type: "integer" }, end: { type: "integer" } },
      },
    },
  },
};
const source = "Mai was born in Huế in 1948. She moved to Melbourne in 1979 and taught mathematics.";

describe.skipIf(!live)("live role plans (real providers, Upstash state)", () => {
  it("slm returns schema-valid claims through the inherited chain", async () => {
    const router = createRouter({ store: new RedisStateStore(`rt:test:roles:${randomUUID().slice(0, 8)}`), env });
    const reply = await completeRole(router, "slm", {
      schema,
      schemaName: "claims_v1",
      maxTokens: 1024,
      messages: [
        { role: "system", content: "Extract atomic factual claims with character offsets into the source. Output JSON only." },
        { role: "user", content: source },
      ],
    });
    const claims = (reply.json as { claims: { text: string; start: number; end: number }[] }).claims;
    expect(claims.length).toBeGreaterThan(0);
    expect(reply.provider).toBe("nim");
    expect(reply.text).not.toMatch(/nvapi-|sk-or-|AIza/);
  }, 120_000);
});
