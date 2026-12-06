import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CRON_SECRET = "test-cron-secret-1234567890";

// Named mocks for Next.js runtime and internal maintenance boundaries (Invariant 8: tests only).
const mockDeps = vi.hoisted(() => ({
  connection: vi.fn(),
  sweepLeases: vi.fn(),
  expireDueExports: vi.fn(),
  retryRetryableFailedErasures: vi.fn(),
}));

vi.mock("next/server", () => ({
  connection: mockDeps.connection,
}));

vi.mock("../../src/app/api/internal/maintenance", () => ({
  sweepLeases: mockDeps.sweepLeases,
}));

vi.mock("@posthumous/services", () => ({
  expireDueExports: mockDeps.expireDueExports,
  retryRetryableFailedErasures: mockDeps.retryRetryableFailedErasures,
}));

function makeCronRequest(secret: string | null = CRON_SECRET): Request {
  const headers = new Headers();
  if (secret) headers.set("authorization", `Bearer ${secret}`);
  return new Request("http://localhost/api/internal/lease-sweep", { method: "POST", headers });
}

describe("POST /api/internal/lease-sweep", () => {
  const priorSecret = process.env.CRON_SECRET;
  let infoSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.env.CRON_SECRET = CRON_SECRET;
    mockDeps.connection.mockReset().mockResolvedValue(undefined);
    mockDeps.sweepLeases.mockReset().mockResolvedValue({
      sessionsExpired: 2,
      turnsFlagged: 1,
      turnsClosed: 1,
    });
    mockDeps.expireDueExports.mockReset().mockResolvedValue({
      expired: 3,
      failed: 0,
      orphansSwept: 2,
    });
    mockDeps.retryRetryableFailedErasures.mockReset().mockResolvedValue({
      scanned: 2,
      retried: 1,
      completed: 1,
      failed: 0,
    });
    infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
  });

  afterEach(() => {
    if (priorSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = priorSecret;
    infoSpy.mockRestore();
  });

  it("surfaces orphansSwept and erasure retry counts in both logs and JSON response", async () => {
    const { POST } = await import("../../src/app/api/internal/lease-sweep/route");
    const res = await POST(makeCronRequest());

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      sessionsExpired: 2,
      turnsFlagged: 1,
      turnsClosed: 1,
      exportsExpired: 3,
      exportsFailed: 0,
      orphansSwept: 2,
      erasuresScanned: 2,
      erasuresRetried: 1,
      erasuresCompleted: 1,
      erasuresFailed: 0,
    });

    expect(mockDeps.retryRetryableFailedErasures).toHaveBeenCalledWith({ limit: 3 });
    expect(infoSpy).toHaveBeenCalledWith("export-expiry", 3, 0, 2);
    expect(infoSpy).toHaveBeenCalledWith("erasure-retry", 2, 1, 1, 0);
  });

  it("guards erasure retry errors without crashing lease-sweep and returns 500 with erasuresError", async () => {
    mockDeps.retryRetryableFailedErasures.mockRejectedValueOnce(new Error("db timeout"));

    const { POST } = await import("../../src/app/api/internal/lease-sweep/route");
    const res = await POST(makeCronRequest());

    expect(res.status).toBe(500);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      orphansSwept: 2,
      erasuresRetried: 0,
      erasuresCompleted: 0,
      erasuresFailed: 0,
      erasuresError: true,
    });
    expect(infoSpy).toHaveBeenCalledWith("erasure-retry", "failed");
  });

  it("rejects unauthorized callers with 401", async () => {
    const { POST } = await import("../../src/app/api/internal/lease-sweep/route");
    const res = await POST(makeCronRequest("wrong-secret-000000000"));
    expect(res.status).toBe(401);
    expect(mockDeps.sweepLeases).not.toHaveBeenCalled();
  });
});
