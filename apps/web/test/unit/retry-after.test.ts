import { describe, expect, it } from "vitest";
import { retryAfterSeconds } from "../../src/lib/talk/retry-after";

describe("retryAfterSeconds", () => {
  it("reads a whole-second Retry-After header", () => {
    expect(retryAfterSeconds("45")).toBe(45);
  });

  it("rounds a fractional wait up to the next second", () => {
    expect(retryAfterSeconds("1.2")).toBe(2);
  });

  it("falls back when the header is missing or not a positive number", () => {
    expect(retryAfterSeconds(null)).toBe(60);
    expect(retryAfterSeconds("")).toBe(60);
    expect(retryAfterSeconds("soon")).toBe(60);
    expect(retryAfterSeconds("0")).toBe(60);
    expect(retryAfterSeconds("-3")).toBe(60);
  });
});
