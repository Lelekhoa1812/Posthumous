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
const FALLBACK_MAX_KEYS = 2_048;

type TokenBucketEntry = {
  tokens: number;
  lastRefillMs: number;
  expiresAtMs: number;
};

let cachedClient: { url: string; token: string; redis: Redis } | null = null;
const fallbackBuckets = new Map<string, TokenBucketEntry>();

function evictFallbackIfFull(nowMs: number): void {
  if (fallbackBuckets.size < FALLBACK_MAX_KEYS) return;
  for (const [key, entry] of fallbackBuckets) {
    if (entry.expiresAtMs <= nowMs) fallbackBuckets.delete(key);
  }
  while (fallbackBuckets.size >= FALLBACK_MAX_KEYS) {
    const oldest = fallbackBuckets.keys().next().value;
    if (oldest === undefined) break;
    fallbackBuckets.delete(oldest);
  }
}

function checkFallbackTokenBucket(key: string, limit: number, windowSec: number): RateLimitResult {
  const nowMs = Date.now();
  const windowMs = windowSec * 1000;
  const refillPerMs = limit / windowMs;
  const existing = fallbackBuckets.get(key);
  let tokens = limit;
  if (existing) {
    const elapsedMs = Math.max(0, nowMs - existing.lastRefillMs);
    tokens = Math.min(limit, existing.tokens + elapsedMs * refillPerMs);
    fallbackBuckets.delete(key);
  }
  evictFallbackIfFull(nowMs);
  if (tokens >= 1) {
    tokens -= 1;
    fallbackBuckets.set(key, {
      tokens,
      lastRefillMs: nowMs,
      expiresAtMs: nowMs + windowMs,
    });
    return { allowed: true, remaining: Math.floor(tokens), retryAfterSec: 0 };
  }
  fallbackBuckets.set(key, {
    tokens,
    lastRefillMs: nowMs,
    expiresAtMs: nowMs + windowMs,
  });
  const retryAfterSec = Math.max(1, Math.ceil((1 - tokens) / (refillPerMs * 1000)));
  return { allowed: false, remaining: 0, retryAfterSec };
}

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

/** Resets cached Redis client handle and in-process fallback buckets. For unit tests only. */
export function resetRateLimitClientForTests(): void {
  cachedClient = null;
  fallbackBuckets.clear();
}

/**
 * Derives a lowercase 64-hex SHA-256 digest of the client IP header.
 * Prefers platform-verified `x-vercel-forwarded-for` and `x-real-ip` before `x-forwarded-for`.
 * Raw IP addresses are never stored in Redis or emitted to logs (Invariant 7).
 */
export function hashClientIp(request: Request): string {
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const raw = vercelForwarded || realIp || forwarded || "unknown";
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
    return checkFallbackTokenBucket(input.key, limit, windowSec);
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
