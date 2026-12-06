import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolveAccount: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  auth: {
    getSession: mocks.getSession,
  },
}));

vi.mock("@posthumous/db", () => ({
  resolveAccount: mocks.resolveAccount,
}));

const { Unauthenticated, apiActor } = await import("../../src/lib/api");

const ACCOUNT_ID = "00000000-0000-4000-8000-0000000000aa";

beforeEach(() => {
  mocks.getSession.mockReset();
  mocks.resolveAccount.mockReset();
  mocks.resolveAccount.mockResolvedValue(ACCOUNT_ID);
});

describe("apiActor session fingerprint derivation (B01.4)", () => {
  it("derives a lowercase 64-hex SHA-256 sessionFingerprint from data.session.id and never exposes the raw id", async () => {
    const rawSessionId = "neon-sess-sensitive-token-9f8e7d6c";
    const expectedDigest = createHash("sha256").update(rawSessionId).digest("hex");

    mocks.getSession.mockResolvedValue({
      data: {
        user: { id: "user-123", email: "keeper@example.test", name: "Keeper" },
        session: { id: rawSessionId },
      },
      error: null,
    });

    const actor = await apiActor(new Request("http://localhost/api/v1/step-up/request", { headers: { "x-request-id": "req-1" } }));

    expect(actor).toEqual({
      accountId: ACCOUNT_ID,
      traceId: "req-1",
      sessionFingerprint: expectedDigest,
    });
    expect(actor.sessionFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(actor)).not.toContain(rawSessionId);
  });

  it("produces distinct fingerprints for distinct sessions of the same account", async () => {
    mocks.getSession
      .mockResolvedValueOnce({
        data: { user: { id: "user-123", email: "keeper@example.test", name: "Keeper" }, session: { id: "session-alpha" } },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { user: { id: "user-123", email: "keeper@example.test", name: "Keeper" }, session: { id: "session-beta" } },
        error: null,
      });

    const actorA = await apiActor(new Request("http://localhost/api/v1/step-up/request"));
    const actorB = await apiActor(new Request("http://localhost/api/v1/step-up/request"));

    expect(actorA.sessionFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(actorB.sessionFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(actorA.sessionFingerprint).not.toBe(actorB.sessionFingerprint);
  });

  it("omits sessionFingerprint when data.session.id is absent or empty", async () => {
    mocks.getSession.mockResolvedValue({
      data: { user: { id: "user-123", email: null, name: null }, session: { id: "" } },
      error: null,
    });

    const actor = await apiActor(new Request("http://localhost/api/v1/step-up/request"));
    expect(actor.accountId).toBe(ACCOUNT_ID);
    expect("sessionFingerprint" in actor).toBe(false);
  });

  it("throws Unauthenticated when Neon Auth returns an error or no user id", async () => {
    mocks.getSession.mockResolvedValue({ data: null, error: { message: "expired" } });
    await expect(apiActor(new Request("http://localhost/api/v1/step-up/request"))).rejects.toBeInstanceOf(Unauthenticated);
  });
});
