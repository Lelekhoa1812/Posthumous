import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { mockGate } = vi.hoisted(() => ({
  mockGate: vi.fn<(request: NextRequest) => Promise<Response>>(),
}));

vi.mock("@/lib/auth/server", () => ({
  auth: {
    middleware: () => mockGate,
  },
}));

import { proxy } from "@/proxy";

describe("proxy /api/v1 auth semantics", () => {
  beforeEach(() => {
    mockGate.mockReset();
  });

  it("converts unauthenticated /api/v1/* redirects into 401 JSON with cache-control: no-store", async () => {
    mockGate.mockResolvedValue(
      NextResponse.redirect("https://example.test/auth/sign-in", { status: 307 }),
    );
    const req = new NextRequest("https://example.test/api/v1/memorials");
    const res = await proxy(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "unauthenticated" });
  });

  it("preserves 307 redirect to /auth/sign-in for unauthenticated browser /app routes", async () => {
    mockGate.mockResolvedValue(
      NextResponse.redirect("https://example.test/auth/sign-in", { status: 307 }),
    );
    const req = new NextRequest("https://example.test/app");
    const res = await proxy(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.test/auth/sign-in");
  });

  it("passes authenticated /api/v1/* responses through untouched", async () => {
    mockGate.mockResolvedValue(NextResponse.next());
    const req = new NextRequest("https://example.test/api/v1/memorials");
    const res = await proxy(req);
    expect(res.status).toBe(200);
  });
});
