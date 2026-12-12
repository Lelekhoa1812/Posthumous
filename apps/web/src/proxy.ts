import { auth } from "@/lib/auth/server";
import { gateWithRetry } from "@/lib/auth/gate-retry";
import { NextResponse, type NextRequest } from "next/server";

const gate = auth.middleware({
  loginUrl: "/auth/sign-in",
  publicRoutes: [
    "/",
    "/vi",
    "/privacy",
    "/terms",
    "/vi/privacy",
    "/vi/terms",
    // Static landing audio in public/landing. Images skip the proxy through the matcher.
    "/landing",
    "/invite",
    "/api/v1/invitations/peek",
    "/auth",
    "/api/auth",
    "/api/health",
    "/api/ready",
    // Schedule and job routes authenticate with CRON_SECRET, not a user session.
    "/api/internal",
    "/.well-known/workflow",
  ],
});

export async function proxy(request: NextRequest) {
  const response = await gateWithRetry(request, gate);
  // Keep Neon Auth's edge gate active on /api/v1/* for defence in depth and cookie refresh,
  // but return JSON 401 + no-store instead of a 307 HTML redirect when unauthenticated.
  if (request.nextUrl.pathname.startsWith("/api/v1/") && response.status >= 300 && response.status < 400) {
    return NextResponse.json(
      { error: "unauthenticated" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
