import { describe, expect, it } from "vitest";
import { rateCooldown, classifyHttp } from "../../src/classify";

describe("spec §5.1", () => {
  it("spec-5.1-8: Retry-After capped at 120s", () => {
    const wait = rateCooldown("300", "", {}, Date.now());
    expect(wait).toBeLessThanOrEqual(120);
  });

  it("spec-5.1-9: 429 without header defaults 30s", () => {
    expect(rateCooldown(null, "", {}, Date.now())).toBe(30);
  });

  it("spec-5.1-16: billing 429 cools 3600s", () => {
    const wait = rateCooldown(null, "insufficient_quota billing", {}, Date.now());
    expect(wait).toBe(3600);
  });

  it("a spent daily quota is tried again when Google's day starts, at midnight Pacific in winter and summer time", () => {
    const daily = "Quota exceeded for quota metric GenerateRequestsPerDayPerProjectPerModel";
    expect(rateCooldown(null, daily, null, Date.UTC(2026, 11, 22, 7, 50))).toBeCloseTo(600, 0);
    expect(rateCooldown(null, daily, null, Date.UTC(2026, 6, 22, 6, 55))).toBeCloseTo(300, 0);
    expect(rateCooldown(null, daily, null, Date.UTC(2026, 11, 22, 8, 0, 1))).toBe(3600);
  });

  it("spec-5.1-16: a spent daily quota cools for an hour at a time, or until UTC midnight when that is sooner", () => {
    expect(rateCooldown(null, "free-models-per-day", {}, Date.UTC(2026, 0, 1, 12, 0, 0))).toBe(3600);
    expect(rateCooldown(null, "free-models-per-day", {}, Date.UTC(2026, 0, 1, 23, 50, 0))).toBe(600);
    // Google sends a short retryDelay with its daily refusal; the daily quota decides.
    const google = '{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","retryDelay":"31s"}';
    expect(rateCooldown(null, google, {}, Date.UTC(2026, 0, 1, 12, 0, 0))).toBe(3600);
  });

  it("spec-5.1-17: Google retryDelay drives cooldown", () => {
    const wait = rateCooldown(null, '{"retryDelay":"45s"}', {}, Date.now());
    expect(wait).toBe(46);
  });

  it("spec-5.1-17: X-RateLimit-Reset when remaining 0", () => {
    const now = Date.now();
    const wait = rateCooldown(null, "", { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "30" }, now);
    expect(wait).toBe(30);
  });
});

describe("spec §5.1 classify side effects", () => {
  it("spec-5.1-6: 5xx yields key cool", () => {
    const r = classifyHttp({ status: 500, raw: "", nowMs: Date.now(), hasSchema: false, shape: { mode: "strict", drop: new Set() } });
    expect(r.kind).toBe("key");
    expect(r.coolSeconds).toBe(10);
  });

  it("spec-5.1-402/408/425 cool seconds", () => {
    expect(classifyHttp({ status: 402, raw: "", nowMs: Date.now(), hasSchema: false, shape: { mode: "strict", drop: new Set() } }).coolSeconds).toBe(120);
    expect(classifyHttp({ status: 408, raw: "", nowMs: Date.now(), hasSchema: false, shape: { mode: "strict", drop: new Set() } }).coolSeconds).toBe(30);
    expect(classifyHttp({ status: 425, raw: "", nowMs: Date.now(), hasSchema: false, shape: { mode: "strict", drop: new Set() } }).coolSeconds).toBe(30);
  });
});