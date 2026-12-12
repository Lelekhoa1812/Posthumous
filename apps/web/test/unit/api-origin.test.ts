import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const mockAuth = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolveAccount: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  auth: {
    getSession: mockAuth.getSession,
  },
}));

vi.mock("@posthumous/db", () => ({
  resolveAccount: mockAuth.resolveAccount,
}));

const { checkSameOrigin, handle, json, problem } = await import("../../src/lib/api");

const ACCOUNT_ID = "00000000-0000-4000-8000-0000000000bb";

beforeEach(() => {
  mockAuth.getSession.mockReset();
  mockAuth.resolveAccount.mockReset();
  mockAuth.getSession.mockResolvedValue({
    data: { user: { id: "user-1", email: "keeper@example.test", name: "Keeper" } },
    error: null,
  });
  mockAuth.resolveAccount.mockResolvedValue(ACCOUNT_ID);
});

describe("same-origin guard (checkSameOrigin + handle)", () => {
  it("allows non-browser / test mutating requests that omit both Origin and Sec-Fetch-Site", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const req = new Request("https://app.example.test/api/v1/memorials", { method });
      expect(checkSameOrigin(req)).toBeNull();
    }
  });

  it("allows safe methods even when cross-site headers are present", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      const req = new Request("https://app.example.test/api/v1/memorials", {
        method,
        headers: {
          origin: "https://evil.example.test",
          "sec-fetch-site": "cross-site",
        },
      });
      expect(checkSameOrigin(req)).toBeNull();
    }
  });

  it("ignores mutating requests outside /api/v1/", () => {
    const req = new Request("https://app.example.test/api/auth/callback", {
      method: "POST",
      headers: {
        origin: "https://evil.example.test",
        "sec-fetch-site": "cross-site",
      },
    });
    expect(checkSameOrigin(req)).toBeNull();
  });

  it("rejects Sec-Fetch-Site: cross-site on every mutating method with 403 cross_origin_forbidden", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const req = new Request("https://app.example.test/api/v1/memorials", {
        method,
        headers: { "sec-fetch-site": "cross-site" },
      });
      const res = checkSameOrigin(req);
      expect(res, `expected 403 for ${method}`).not.toBeNull();
      expect(res!.status).toBe(403);
      expect(res!.headers.get("cache-control")).toBe("no-store");
      expect(await res!.json()).toEqual({ error: "cross_origin_forbidden" });
    }
  });

  it("rejects mismatched, null, subdomain, port-mismatched, scheme-mismatched and malformed Origin headers", async () => {
    const badCases: Array<{ label: string; headers: Record<string, string> }> = [
      { label: "different host", headers: { origin: "https://evil.example.test" } },
      { label: "different scheme", headers: { origin: "http://app.example.test" } },
      { label: "different port", headers: { origin: "https://app.example.test:8443" } },
      {
        label: "same-site subdomain spoofing",
        headers: { origin: "https://evil.app.example.test", "sec-fetch-site": "same-site" },
      },
      { label: "Origin: null", headers: { origin: "null" } },
      { label: "malformed Origin", headers: { origin: "not a url" } },
    ];

    for (const c of badCases) {
      const req = new Request("https://app.example.test/api/v1/memorials", {
        method: "POST",
        headers: c.headers,
      });
      const res = checkSameOrigin(req);
      expect(res, `expected 403 for ${c.label}`).not.toBeNull();
      expect(res!.status).toBe(403);
      expect(await res!.json()).toEqual({ error: "cross_origin_forbidden" });
    }
  });

  it("allows matching Origin directly, via Host, via x-forwarded-host/proto, and default port normalization", () => {
    const direct = new Request("https://app.example.test/api/v1/memorials", {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(checkSameOrigin(direct)).toBeNull();

    const defaultPort = new Request("https://app.example.test/api/v1/memorials", {
      method: "PATCH",
      headers: { origin: "https://app.example.test:443" },
    });
    expect(checkSameOrigin(defaultPort)).toBeNull();

    const viaForwarded = new Request("http://127.0.0.1:3000/api/v1/memorials", {
      method: "DELETE",
      headers: {
        origin: "https://memorial.example.test",
        "x-forwarded-host": "memorial.example.test, internal-proxy.local",
        "x-forwarded-proto": "https, http",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(checkSameOrigin(viaForwarded)).toBeNull();

    const viaHost = new Request("http://127.0.0.1:3000/api/v1/memorials", {
      method: "PUT",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    expect(checkSameOrigin(viaHost)).toBeNull();

    const mismatchedForwarded = new Request("http://127.0.0.1:3000/api/v1/memorials", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1:3000",
        "x-forwarded-host": "memorial.example.test",
        "x-forwarded-proto": "https",
      },
    });
    expect(checkSameOrigin(mismatchedForwarded)?.status).toBe(403);
  });

  it("handle() blocks cross-origin requests with 403 before invoking auth or handler", async () => {
    const fn = vi.fn(async () => json({ ok: true }));
    const req = new Request("https://app.example.test/api/v1/memorials", {
      method: "POST",
      headers: {
        origin: "https://attacker.example.test",
        "sec-fetch-site": "cross-site",
      },
    });

    const res = await handle(req, fn);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "cross_origin_forbidden" });
    expect(mockAuth.getSession).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });

  it("handle() allows same-origin mutating requests through to auth and handler", async () => {
    const fn = vi.fn(async () => json({ ok: true }));
    const req = new Request("https://app.example.test/api/v1/memorials", {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "sec-fetch-site": "same-origin",
      },
    });

    const res = await handle(req, fn);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mockAuth.getSession).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("next.config.ts includes Strict-Transport-Security and connect-src for self + ElevenLabs WS", () => {
    const cfg = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");
    expect(cfg).toContain("Strict-Transport-Security");
    expect(cfg).toContain("max-age=63072000; includeSubDomains");
    expect(cfg).toContain("connect-src 'self' wss://api.elevenlabs.io");
    expect(cfg).toContain("media-src 'self' blob:");
  });
});

describe("problem responses", () => {
  it("names the wait on a 429 and leaves other errors without Retry-After", () => {
    const limited = problem(429, "rate_limited", 60);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(limited.headers.get("cache-control")).toBe("no-store");
    expect(problem(400, "invalid_request").headers.get("retry-after")).toBeNull();
  });
  it("sends Retry-After from the talk turn route when admission is rate limited", () => {
    const route = readFileSync(resolve(__dirname, "../../src/app/api/v1/talk/[sessionId]/turns/route.ts"), "utf8");
    expect(route).toContain('problem(429, "rate_limited", TURN_WINDOW_SEC)');
  });
});
