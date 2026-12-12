import type { NextRequest } from "next/server";

/** Neon Auth's session cookie. Its presence means the visitor signed in; the session check decides if it still holds. */
const SESSION_COOKIE = "__Secure-neon-auth.session_token";

/**
 * A signed-in visitor is sent to sign-in whenever one upstream session check fails, even for a 7-day session that is
 * still valid (the gate treats any failed check as signed out). When the session cookie is present, check once more
 * before redirecting, so a single slow or failed check does not sign the family member out (owner report 2026-12-13).
 */
export async function gateWithRetry(request: NextRequest, check: (request: NextRequest) => Promise<Response>): Promise<Response> {
  const first = await check(request);
  const redirected = first.status >= 300 && first.status < 400;
  if (!redirected || !request.cookies.has(SESSION_COOKIE)) return first;
  const location = first.headers.get("location") ?? "";
  if (!location.includes("/auth/sign-in")) return first;
  return check(request);
}
