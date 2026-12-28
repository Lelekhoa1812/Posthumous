import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockApi = vi.fn();

vi.mock("@/lib/client-api", () => ({
  api: (...args: unknown[]) => mockApi(...args),
}));

const { completeLeaveMemorial } = await import("@/components/people/leave-memorial");
const { completeInviteAccept, completeInviteAcceptDetailed } = await import("@/components/people/invite-accept");

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const SUBJECT_ID = "00000000-0000-4000-8000-000000000501";

beforeEach(() => {
  mockApi.mockReset();
});

describe("Wave 14C people components Next.js router navigation", () => {
  it("uses Next.js useRouter() instead of window.location.href in LeaveMemorial and InviteAccept", () => {
    for (const rel of ["src/components/people/leave-memorial.tsx", "src/components/people/invite-accept.tsx"]) {
      const src = readFileSync(resolve(WEB_ROOT, rel), "utf8");
      expect(src, `${rel} must import useRouter from next/navigation`).toContain('from "next/navigation"');
      expect(src, `${rel} must not use window.location`).not.toContain("window.location");
    }
  });

  it("navigates via router.push('/app') and router.refresh() after leaving a memorial", async () => {
    const router = { push: vi.fn(), refresh: vi.fn() };
    mockApi.mockResolvedValueOnce({ ok: true, status: 200, data: { subjectId: SUBJECT_ID, seatsLeft: 1 } });

    await expect(completeLeaveMemorial(SUBJECT_ID, router)).resolves.toBe(true);
    expect(mockApi).toHaveBeenCalledWith(`/memorials/${SUBJECT_ID}/people/leave`, { json: {} });
    expect(router.push).toHaveBeenCalledWith("/app");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not navigate when leaving a memorial fails", async () => {
    const router = { push: vi.fn(), refresh: vi.fn() };
    mockApi.mockResolvedValueOnce({ ok: false, status: 500, code: "server_error" });

    await expect(completeLeaveMemorial(SUBJECT_ID, router)).resolves.toBe(false);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("navigates via router.push('/app/m/<subjectId>') and router.refresh() after accepting an invitation", async () => {
    const router = { push: vi.fn(), refresh: vi.fn() };
    mockApi.mockResolvedValueOnce({ ok: true, status: 200, data: { subjectId: SUBJECT_ID } });

    await expect(
      completeInviteAccept({ token: "invite-token-123", disclosureVersion: "2026-01" }, router),
    ).resolves.toBe(true);
    expect(mockApi).toHaveBeenCalledWith("/invitations/accept", {
      json: { token: "invite-token-123", confirmAdult: true, disclosureVersion: "2026-01" },
    });
    expect(router.push).toHaveBeenCalledWith(`/app/m/${SUBJECT_ID}`);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not navigate when accepting an invitation fails", async () => {
    const router = { push: vi.fn(), refresh: vi.fn() };
    mockApi.mockResolvedValueOnce({ ok: false, status: 400, code: "invalid_token" });

    await expect(
      completeInviteAccept({ token: "bad-token", disclosureVersion: "2026-01" }, router),
    ).resolves.toBe(false);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("returns invitation_email_mismatch so the invite page can name the wrong account", async () => {
    const router = { push: vi.fn(), refresh: vi.fn() };
    mockApi.mockResolvedValueOnce({ ok: false, status: 403, code: "invitation_email_mismatch" });

    await expect(
      completeInviteAcceptDetailed({ token: "invite-token-123", disclosureVersion: "2026-01" }, router),
    ).resolves.toEqual({ ok: false, code: "invitation_email_mismatch" });
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("names the invited email when the signed-in account does not match", () => {
    const src = readFileSync(resolve(WEB_ROOT, "src/components/people/invite-accept.tsx"), "utf8");
    expect(src).toContain('result.code === "invitation_email_mismatch" ? copy.acceptEmailMismatch : copy.acceptInvalid');
  });
});
