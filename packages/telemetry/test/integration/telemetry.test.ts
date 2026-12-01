import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const runTag = randomUUID().slice(0, 8);

const { attachVercelPoolIfAvailable, closeTelemetry, ensureCollections, flushTelemetryBuffer, providerCallsCollection } =
  await import("../../src/index.js");
const { recordProviderCall } = await import("../../src/record.js");
const { COLLECTIONS } = await import("../../src/schemas.js");
const { mongoDb } = await import("../../src/client.js");

// CI holds only Neon test + Upstash secrets; locally a missing URI is a hard failure.
const configured = Boolean(process.env.MONGODB_APP_URI);
if (!configured && !process.env.CI) throw new Error("MONGODB_APP_URI required");

describe.skipIf(!configured)("mongodb telemetry integration", () => {
  beforeAll(async () => {
    await attachVercelPoolIfAvailable();
    await ensureCollections();
  }, 60_000);

  afterAll(async () => {
    const col = providerCallsCollection();
    await col.deleteMany({ provider: `vitest-${runTag}` });
    await flushTelemetryBuffer();
    await closeTelemetry();
  });

  it("ensureCollections and write/read provider_call", async () => {
    recordProviderCall({
      provider: `vitest-${runTag}`,
      model: "integration",
      key_fp: "abcd1234abcd",
      role: "test",
      status: "ok",
      elapsed_ms: 12,
      at: new Date(),
    });
    await flushTelemetryBuffer();
    const found = await providerCallsCollection().findOne({ provider: `vitest-${runTag}` });
    expect(found?.status).toBe("ok");
  });

  it("validator rejects unknown fields such as prompt", async () => {
    const col = providerCallsCollection();
    await expect(
      col.insertOne({
        provider: `vitest-${runTag}`,
        model: "x",
        key_fp: "abcd1234abcd",
        role: "test",
        status: "ok",
        elapsed_ms: 1,
        at: new Date(),
        prompt: "secret",
      }),
    ).rejects.toBeTruthy();
  });

  it("TTL index exists on provider_calls.at", async () => {
    const indexes = await mongoDb().collection(COLLECTIONS.providerCalls).indexes();
    const ttl = indexes.find((i) => i.expireAfterSeconds != null && Object.keys(i.key).includes("at"));
    expect(ttl?.expireAfterSeconds).toBe(30 * 24 * 60 * 60);
  });
});