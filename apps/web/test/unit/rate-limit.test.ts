import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRedisState = vi.hoisted(() => {
  const store = new Map<string, number>();
  const expiries = new Map<string, number>();
  const keysTouched: string[] = [];
  let failWith: Error | null = null;

  return {
    store,
    expiries,
    keysTouched,
    setFail(err: Error | null) {
      failWith = err;
    },
    getFail() {
      return failWith;
    },
    reset() {
      store.clear();
      expiries.clear();
      keysTouched.length = 0;
      failWith = null;
    },
  };
});

const mockPeek = vi.hoisted(() => ({
  peekInvitation: vi.fn(),
}));

vi.mock("@upstash/redis", () => ({
  Redis: class MockUpstashRedis {
    pipeline() {
      const ops: Array<() => number | null> = [];
      return {
        incr(key: string) {
          mockRedisState.keysTouched.push(key);
          ops.push(() => {
            const next = (mockRedisState.store.get(key) ?? 0) + 1;
            mockRedisState.store.set(key, next);
            return next;
          });
        },
        expire(key: string, ttlSec: number) {
          mockRedisState.keysTouched.push(key);
          ops.push(() => {
            mockRedisState.expiries.set(key, ttlSec);
            return 1;
          });
        },
        get(key: string) {
          mockRedisState.keysTouched.push(key);
          ops.push(() => mockRedisState.store.get(key) ?? null);
        },
        async exec() {
          const err = mockRedisState.getFail();
          if (err) throw err;
          return ops.map((op) => op());
        },
      };
    }
  },
}));

vi.mock("@/lib/auth/server", () => ({
  auth: {
    getSession: vi.fn(),
  },
}));

vi.mock("@posthumous/db", () => ({
  resolveAccount: vi.fn(),
}));

vi.mock("@posthumous/store-scope", () => ({
  redisKeyNamespace: () => "preview",
}));

vi.mock("@posthumous/services", () => ({
  peekInvitation: mockPeek.peekInvitation,
  ServiceError: class MockServiceError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

const {
  checkRateLimit,
  enforceRateLimit,
  hashClientIp,
  resetRateLimitClientForTests,
} = await import("../../src/lib/rate-limit");
const { POST: postPeek } = await import("../../src/app/api/v1/invitations/peek/route");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-06T00:00:00.000Z"));
  vi.unstubAllEnvs();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret-redis-token");
  mockRedisState.reset();
  mockPeek.peekInvitation.mockReset();
  resetRateLimitClientForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  mockRedisState.reset();
  resetRateLimitClientForTests();
});

describe("sliding-window rate limiter", () => {
  it("fails open when Upstash Redis is unconfigured", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    resetRateLimitClientForTests();

    const res = await checkRateLimit({ key: "test:acct", limit: 2, windowSec: 60 });
    expect(res).toEqual({ allowed: true, remaining: 2, retryAfterSec: 0 });
    expect(mockRedisState.keysTouched).toHaveLength(0);
  });

  it("falls back to a bounded in-process token bucket on Redis errors and logs only the error name (Invariant 7)", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      mockRedisState.setFail(new TypeError("secret-token-should-not-log"));
      const r1 = await checkRateLimit({ key: "talk:metrics:acct-1", limit: 2, windowSec: 60 });
      const r2 = await checkRateLimit({ key: "talk:metrics:acct-1", limit: 2, windowSec: 60 });
      const r3 = await checkRateLimit({ key: "talk:metrics:acct-1", limit: 2, windowSec: 60 });
      expect(r1).toEqual({ allowed: true, remaining: 1, retryAfterSec: 0 });
      expect(r2).toEqual({ allowed: true, remaining: 0, retryAfterSec: 0 });
      expect(r3.allowed).toBe(false);
      expect(r3.remaining).toBe(0);
      expect(r3.retryAfterSec).toBeGreaterThanOrEqual(1);
      expect(errSpy).toHaveBeenCalledWith("rate_limit_error", { name: "TypeError" });
      expect(JSON.stringify(errSpy.mock.calls)).not.toContain("secret-token-should-not-log");
      expect(JSON.stringify(errSpy.mock.calls)).not.toContain("acct-1");
    } finally {
      errSpy.mockRestore();
    }
  });

  it("enforces limits within a window and slides carryover weight into the next bucket", async () => {
    // At t=0s of a 60s window, allow 3 requests and reject the 4th.
    const r1 = await checkRateLimit({ key: "stories:extract:u1", limit: 3, windowSec: 60 });
    const r2 = await checkRateLimit({ key: "stories:extract:u1", limit: 3, windowSec: 60 });
    const r3 = await checkRateLimit({ key: "stories:extract:u1", limit: 3, windowSec: 60 });
    const r4 = await checkRateLimit({ key: "stories:extract:u1", limit: 3, windowSec: 60 });

    expect(r1).toEqual({ allowed: true, remaining: 2, retryAfterSec: 0 });
    expect(r2).toEqual({ allowed: true, remaining: 1, retryAfterSec: 0 });
    expect(r3).toEqual({ allowed: true, remaining: 0, retryAfterSec: 0 });
    expect(r4.allowed).toBe(false);
    expect(r4.remaining).toBe(0);
    expect(r4.retryAfterSec).toBe(60);

    // Keys are namespaced and carry a 2*windowSec expiry.
    const currKey = mockRedisState.keysTouched[0]!;
    expect(currKey.startsWith("preview:rl:stories:extract:u1:")).toBe(true);
    expect(mockRedisState.expiries.get(currKey)).toBe(120);

    // Move 15s into the next bucket (t = 75s): prevCount=4, prevWeight=0.75 => 3.0 + 1 = 4 > 3 (still blocked).
    vi.advanceTimersByTime(75_000);
    const earlyNext = await checkRateLimit({ key: "stories:extract:u1", limit: 3, windowSec: 60 });
    expect(earlyNext.allowed).toBe(false);
    expect(earlyNext.retryAfterSec).toBe(45);

    // Move to 45s into the next bucket (t = 105s): prevWeight=0.25 => 4*0.25 + 2 = 3 <= 3 (allowed!).
    vi.advanceTimersByTime(30_000);
    const laterNext = await checkRateLimit({ key: "stories:extract:u1", limit: 3, windowSec: 60 });
    expect(laterNext.allowed).toBe(true);
  });

  it("hashes client IP headers with SHA-256 and never stores raw IPs (Invariant 7)", () => {
    const ip = "203.0.113.42";
    const expected = createHash("sha256").update(ip).digest("hex");

    const fromXff = new Request("https://app.example.test/api/v1/invitations/peek", {
      method: "POST",
      headers: { "x-forwarded-for": `${ip}, 10.0.0.1` },
    });
    expect(hashClientIp(fromXff)).toBe(expected);
    expect(hashClientIp(fromXff)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashClientIp(fromXff)).not.toContain(ip);

    const fromRealIp = new Request("https://app.example.test/api/v1/invitations/peek", {
      method: "POST",
      headers: { "x-real-ip": ip },
    });
    expect(hashClientIp(fromRealIp)).toBe(expected);

    // Prefers x-vercel-forwarded-for > x-real-ip > x-forwarded-for so spoofed XFF cannot bypass limits.
    const vercelIp = "198.51.100.10";
    const realIp = "198.51.100.20";
    const spoofedXff = "198.51.100.99";
    const withVercel = new Request("https://app.example.test/api/v1/invitations/peek", {
      method: "POST",
      headers: {
        "x-vercel-forwarded-for": `${vercelIp}, 10.0.0.1`,
        "x-real-ip": realIp,
        "x-forwarded-for": spoofedXff,
      },
    });
    expect(hashClientIp(withVercel)).toBe(createHash("sha256").update(vercelIp).digest("hex"));

    const withRealOverXff = new Request("https://app.example.test/api/v1/invitations/peek", {
      method: "POST",
      headers: {
        "x-real-ip": realIp,
        "x-forwarded-for": spoofedXff,
      },
    });
    expect(hashClientIp(withRealOverXff)).toBe(createHash("sha256").update(realIp).digest("hex"));

    const fallback = new Request("https://app.example.test/api/v1/invitations/peek", {
      method: "POST",
    });
    expect(hashClientIp(fallback)).toBe(createHash("sha256").update("unknown").digest("hex"));
  });

  it("enforceRateLimit returns 429 { error: 'rate_limited' } with retry-after and no-store when exceeded", async () => {
    expect(await enforceRateLimit({ key: "talk:prefetch:u2", limit: 1, windowSec: 60 })).toBeNull();
    const blocked = await enforceRateLimit({ key: "talk:prefetch:u2", limit: 1, windowSec: 60 });
    expect(blocked).not.toBeNull();
    expect(blocked!.status).toBe(429);
    expect(blocked!.headers.get("cache-control")).toBe("no-store");
    expect(Number(blocked!.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(await blocked!.json()).toEqual({ error: "rate_limited" });
  });

  it("POST /api/v1/invitations/peek enforces IP-hashed 20/60s rate limit and same-origin guard without leaking raw IP", async () => {
    const rawIp = "198.51.100.77";
    mockPeek.peekInvitation.mockResolvedValue({ subjectDisplayName: "Grandma", inviteLabel: "Family" });

    // Cross-site request is blocked with 403 before rate limiting or peeking.
    const crossSite = await postPeek(
      new Request("https://app.example.test/api/v1/invitations/peek", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "cross-site",
          "x-forwarded-for": rawIp,
        },
        body: JSON.stringify({ token: "a".repeat(32) }),
      }),
    );
    expect(crossSite.status).toBe(403);
    expect(await crossSite.json()).toEqual({ error: "cross_origin_forbidden" });

    for (let i = 0; i < 20; i += 1) {
      const res = await postPeek(
        new Request("https://app.example.test/api/v1/invitations/peek", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": rawIp,
          },
          body: JSON.stringify({ token: "a".repeat(32) }),
        }),
      );
      expect(res.status, `call ${i + 1} should succeed`).toBe(200);
    }

    const throttled = await postPeek(
      new Request("https://app.example.test/api/v1/invitations/peek", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": rawIp,
        },
        body: JSON.stringify({ token: "a".repeat(32) }),
      }),
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("retry-after")).toBeTruthy();
    expect(await throttled.json()).toEqual({ error: "rate_limited" });

    // Zero raw IP addresses in any Redis key touched.
    expect(mockRedisState.keysTouched.length).toBeGreaterThan(0);
    for (const k of mockRedisState.keysTouched) {
      expect(k).not.toContain(rawIp);
    }
  });
});
