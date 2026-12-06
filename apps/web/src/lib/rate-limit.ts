import { Redis } from "@upstash/redis";
import { redisKeyNamespace } from "@posthumous/store-scope";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";

export type RateLimitInput = {
  /** Logical opaque key (e.g. `talk:prefetch:<accountId>` or `invitations:peek:<ipSha256>`). Never raw IPs or user content. */
  key: string;
  limit: number;
  windowSec: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
};

const REDIS_TIMEOUT_MS = 1_500;

let cachedClient: { url: string; token: string; redis: Redis } | null = null;

function getRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  if (cachedClient && cachedClient.url === url && cachedClient.token === token) {
    return cachedClient.redis;
  }
  const redis = new Redis({
    url,
    token,
    signal: () => AbortSignal.timeout(REDIS_TIMEOUT_MS),
  });
  cachedClient = { url, token, redis };
  return redis;
}

/** Resets cached Redis client handle. For unit tests only. */
export function resetRateLimitClientForTests(): void {
  cachedClient = null;
}

/**
 * Derives a lowercase 64-hex SHA-256 digest of the client IP header.
 * Raw IP addresses are never stored in Redis or emitted to logs (Invariant 7).
 */
export function hashClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const raw = forwarded || realIp || "unknown";
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Redis-backed weighted sliding-window rate limiter.
 * Uses a single pipeline round-trip across current and previous window buckets.
 * Fails open when Redis is unconfigured (local tests) or transiently unavailable.
 */
export async function checkRateLimit(input: RateLimitInput): Promise<RateLimitResult> {
  const limit = Math.max(1, Math.floor(input.limit));
  const windowSec = Math.max(1, Math.floor(input.windowSec));
  const redis = getRedis();
  if (!redis) {
    return { allowed: true, remaining: limit, retryAfterSec: 0 };
  }

  const nowSec = Date.now() / 1000;
  const bucket = Math.floor(nowSec / windowSec);
  const elapsed = nowSec - bucket * windowSec;
  const prevWeight = (windowSec - elapsed) / windowSec;

  const ns = redisKeyNamespace();
  const currKey = `${ns}:rl:${input.key}:${bucket}`;
  const prevKey = `${ns}:rl:${input.key}:${bucket - 1}`;

  try {
    const pipe = redis.pipeline();
    pipe.incr(currKey);
    pipe.expire(currKey, windowSec * 2);
    pipe.get<number | string | null>(prevKey);
    const results = await pipe.exec<[number, number, number | string | null]>();
    const currCount = Number(results[0] ?? 0);
    const prevCount = Number(results[2] ?? 0);
    const estimated = prevCount * prevWeight + currCount;
    const allowed = estimated <= limit;
    const remaining = Math.max(0, Math.floor(limit - estimated));
    const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil(windowSec - elapsed));
    return { allowed, remaining, retryAfterSec };
  } catch (err) {
    console.error("rate_limit_error", { name: err instanceof Error ? err.name : "unknown" });
    return { allowed: true, remaining: limit, retryAfterSec: 0 };
  }
}

export function rateLimitResponse(retryAfterSec: number): NextResponse {
  return NextResponse.json(
    { error: "rate_limited" },
    {
      status: 429,
      headers: {
        "cache-control": "no-store",
        "retry-after": String(Math.max(1, Math.ceil(retryAfterSec))),
      },
    },
  );
}

export async function enforceRateLimit(input: RateLimitInput): Promise<NextResponse | null> {
  const result = await checkRateLimit(input);
  if (result.allowed) return null;
  return rateLimitResponse(result.retryAfterSec);
}
