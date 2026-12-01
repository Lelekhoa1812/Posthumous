import { afterEach, describe, expect, it } from "vitest";
import { redisKeyNamespace } from "@posthumous/store-scope";

const prior = { ...process.env };

afterEach(() => {
  process.env = { ...prior };
});

describe("voice redis namespace", () => {
  it("follows STORE_SCOPE", () => {
    process.env.STORE_SCOPE = "preview";
    expect(redisKeyNamespace()).toBe("preview");
    process.env.STORE_SCOPE = "production";
    expect(redisKeyNamespace()).toBe("production");
  });
});