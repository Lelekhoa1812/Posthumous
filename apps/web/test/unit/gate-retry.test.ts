import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { gateWithRetry } from "../../src/lib/auth/gate-retry";

const toSignIn = () => new Response(null, { status: 307, headers: { location: "https://x.test/auth/sign-in" } });
const ok = () => new Response(null, { status: 200 });
const signedIn = () => new NextRequest("https://x.test/app", { headers: { cookie: "__Secure-neon-auth.session_token=abc" } });

describe("gateWithRetry", () => {
  it("checks a signed-in visitor once more before sending them to sign-in", async () => {
    const check = vi.fn().mockResolvedValueOnce(toSignIn()).mockResolvedValueOnce(ok());
    expect((await gateWithRetry(signedIn(), check)).status).toBe(200);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("still redirects when the second check also fails", async () => {
    const check = vi.fn().mockResolvedValue(toSignIn());
    expect((await gateWithRetry(signedIn(), check)).status).toBe(307);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("does not retry a visitor with no session cookie", async () => {
    const check = vi.fn().mockResolvedValue(toSignIn());
    await gateWithRetry(new NextRequest("https://x.test/app"), check);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("does not retry an allowed request", async () => {
    const check = vi.fn().mockResolvedValue(ok());
    await gateWithRetry(signedIn(), check);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
