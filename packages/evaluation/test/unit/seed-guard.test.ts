import { describe, expect, it } from "vitest";
import { assertSeedAllowed } from "../../src/seed.js";

describe("seed guard", () => {
  it("refuses to run unless SEED_ALLOW=1 and the URL is the test branch", () => {
    expect(() => assertSeedAllowed({ SEED_ALLOW: "0", NEON_POSTGRES_URL: "postgres://test", NEON_POSTGRES_URL_TEST: "postgres://test" })).toThrow(/SEED_ALLOW/);
    expect(() => assertSeedAllowed({ SEED_ALLOW: "1", NEON_POSTGRES_URL: "postgres://prod", NEON_POSTGRES_URL_TEST: "postgres://test" })).toThrow(/test branch/);
    expect(() => assertSeedAllowed({ SEED_ALLOW: "1", NEON_POSTGRES_URL: "postgres://test", NEON_POSTGRES_URL_TEST: "postgres://test" })).not.toThrow();
  });
});
