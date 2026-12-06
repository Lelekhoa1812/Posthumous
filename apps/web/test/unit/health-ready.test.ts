import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockDeps = vi.hoisted(() => ({
  connection: vi.fn<() => Promise<void>>(),
  pgQuery: vi.fn<() => Promise<unknown>>(),
  redisPing: vi.fn<() => Promise<string>>(),
  s3Send: vi.fn<(cmd: unknown, opts?: unknown) => Promise<unknown>>(),
  s3Destroy: vi.fn<() => void>(),
  s3Buckets: [] as string[],
  mongoCommand: vi.fn<() => Promise<{ authInfo?: { authenticatedUserRoles?: { role: string; db: string }[] } }>>(),
  mongoClose: vi.fn<() => Promise<void>>(),
  loadLimits: vi.fn<() => unknown>(),
  loadPolicies: vi.fn<() => unknown>(),
}));

vi.mock("next/server", () => ({
  connection: mockDeps.connection,
}));

vi.mock("@/lib/db", () => ({
  appPool: () => ({ query: mockDeps.pgQuery }),
}));

vi.mock("@upstash/redis", () => ({
  Redis: class MockRedis {
    ping = mockDeps.redisPing;
  },
}));

vi.mock("@aws-sdk/client-s3", () => ({
  HeadBucketCommand: class MockHeadBucketCommand {
    readonly input: { Bucket: string };
    constructor(input: { Bucket: string }) {
      this.input = input;
      mockDeps.s3Buckets.push(input.Bucket);
    }
  },
  S3Client: class MockS3Client {
    send = mockDeps.s3Send;
    destroy = mockDeps.s3Destroy;
  },
}));

vi.mock("mongodb", () => ({
  MongoClient: class MockMongoClient {
    db() {
      return { command: mockDeps.mongoCommand };
    }
    close = mockDeps.mongoClose;
  },
}));

vi.mock("@posthumous/contracts", () => ({
  loadLimits: mockDeps.loadLimits,
  loadPolicies: mockDeps.loadPolicies,
}));

vi.mock("@posthumous/store-scope", () => ({
  mongoDbName: () => "posthumous_preview",
  assertRuntimeStoreScope: () => undefined,
}));

const { GET: getHealth } = await import("../../src/app/api/health/route");
const { GET: getReady } = await import("../../src/app/api/ready/route");
const { readiness, resetReadinessCacheForTests } = await import("../../src/lib/ready");

function wireAllHealthy(): void {
  mockDeps.connection.mockResolvedValue(undefined);
  mockDeps.pgQuery.mockResolvedValue({ rows: [{ "?column?": 1 }] });
  mockDeps.redisPing.mockResolvedValue("PONG");
  mockDeps.s3Send.mockResolvedValue({});
  mockDeps.mongoCommand.mockResolvedValue({
    authInfo: { authenticatedUserRoles: [{ db: "posthumous_preview", role: "readWrite" }] },
  });
  mockDeps.mongoClose.mockResolvedValue(undefined);
  mockDeps.loadLimits.mockReturnValue({});
  mockDeps.loadPolicies.mockReturnValue({});
}

beforeEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.stubEnv("MONGODB_APP_URI", "mongodb://test-user:test-pass@localhost:27017/posthumous_preview");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
  mockDeps.connection.mockReset();
  mockDeps.pgQuery.mockReset();
  mockDeps.redisPing.mockReset();
  mockDeps.s3Send.mockReset();
  mockDeps.s3Destroy.mockReset();
  mockDeps.s3Buckets.length = 0;
  mockDeps.mongoCommand.mockReset();
  mockDeps.mongoClose.mockReset();
  mockDeps.loadLimits.mockReset();
  mockDeps.loadPolicies.mockReset();
  resetReadinessCacheForTests();
  wireAllHealthy();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetReadinessCacheForTests();
});

describe("B00.7 health & readiness routes", () => {
  it("GET /api/health returns 200 { status: 'ok' } with cache-control: no-store", async () => {
    const res = await getHealth();
    expect(mockDeps.connection).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("GET /api/ready returns 200 when all dependencies are healthy", async () => {
    const res = await getReady();
    expect(mockDeps.connection).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { status: string; checks: Record<string, { ok: boolean; ms: number }> };
    expect(body.status).toBe("ok");
    expect(body.checks.postgres.ok).toBe(true);
    expect(body.checks.redis.ok).toBe(true);
    expect(body.checks.s3.ok).toBe(true);
    expect(body.checks.mongo.ok).toBe(true);
    expect(body.checks.config.ok).toBe(true);
    expect(mockDeps.s3Destroy).toHaveBeenCalledTimes(1);
    expect(mockDeps.mongoClose).toHaveBeenCalledTimes(1);
  });

  it("GET /api/ready returns 503 degraded when any check fails", async () => {
    mockDeps.pgQuery.mockRejectedValueOnce(new Error("connection refused"));
    mockDeps.mongoCommand.mockResolvedValueOnce({
      authInfo: { authenticatedUserRoles: [{ db: "posthumous_preview", role: "read" }] },
    });

    const res = await getReady();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { status: string; checks: Record<string, { ok: boolean }> };
    expect(body.status).toBe("error");
    expect(body.checks.postgres.ok).toBe(false);
    expect(body.checks.mongo.ok).toBe(false);
    expect(body.checks.redis.ok).toBe(true);
    expect(body.checks.s3.ok).toBe(true);
    expect(body.checks.config.ok).toBe(true);
  });

  it("uses S3_BUCKET env override when set and defaults to posthumousfiles when unset or blank", async () => {
    vi.stubEnv("S3_BUCKET", "");
    await readiness();
    expect(mockDeps.s3Buckets).toEqual(["posthumousfiles"]);

    resetReadinessCacheForTests();
    mockDeps.s3Buckets.length = 0;
    vi.stubEnv("S3_BUCKET", "  custom-memorial-bucket  ");
    await readiness();
    expect(mockDeps.s3Buckets).toEqual(["custom-memorial-bucket"]);
  });

  it("deduplicates concurrent bursts via single-flight and caches results for 5 seconds", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T00:00:00.000Z"));

    let releasePg!: () => void;
    const pgGate = new Promise<void>((resolve) => {
      releasePg = resolve;
    });
    mockDeps.pgQuery.mockImplementationOnce(async () => {
      await pgGate;
      return { rows: [{ "?column?": 1 }] };
    });

    const burst = Promise.all([readiness(), readiness(), readiness(), readiness()]);
    await vi.advanceTimersByTimeAsync(10);
    releasePg();
    const reports = await burst;

    // Only one backend probe ran for all 4 concurrent callers.
    expect(mockDeps.pgQuery).toHaveBeenCalledTimes(1);
    expect(mockDeps.redisPing).toHaveBeenCalledTimes(1);
    expect(mockDeps.s3Send).toHaveBeenCalledTimes(1);
    expect(mockDeps.mongoCommand).toHaveBeenCalledTimes(1);
    expect(reports.every((r) => r.status === "ok")).toBe(true);

    // Within 5 seconds, subsequent calls hit the in-memory cache.
    await vi.advanceTimersByTimeAsync(4_000);
    const cached = await readiness();
    expect(cached.status).toBe("ok");
    expect(mockDeps.pgQuery).toHaveBeenCalledTimes(1);

    // Past 5 seconds, cache expires and a fresh probe runs.
    await vi.advanceTimersByTimeAsync(1_500);
    const refreshed = await readiness();
    expect(refreshed.status).toBe("ok");
    expect(mockDeps.pgQuery).toHaveBeenCalledTimes(2);
    expect(mockDeps.s3Send).toHaveBeenCalledTimes(2);
  });
});
