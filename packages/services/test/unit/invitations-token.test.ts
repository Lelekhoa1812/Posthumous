import { createHash, timingSafeEqual } from "node:crypto";
import { describe, expect, it } from "vitest";

function tokenSha256(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

describe("invitation token hashing", () => {
  it("hashes tokens to 64 hex chars", () => {
    const raw = "a".repeat(43);
    expect(tokenSha256(raw)).toHaveLength(64);
    expect(tokenSha256(raw)).toMatch(/^[0-9a-f]+$/);
  });

  it("compares digests in constant time", () => {
    const a = Buffer.from(tokenSha256("token-one"), "utf8");
    const b = Buffer.from(tokenSha256("token-one"), "utf8");
    const c = Buffer.from(tokenSha256("token-two"), "utf8");
    expect(timingSafeEqual(a, b)).toBe(true);
    expect(timingSafeEqual(a, c)).toBe(false);
  });
});