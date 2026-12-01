import { auth } from "@/lib/auth/server";
import type { NextRequest } from "next/server";

const gate = auth.middleware({
  loginUrl: "/auth/sign-in",
  publicRoutes: [
    "/",
    "/auth",
    "/api/auth",
    "/api/health",
    "/api/ready",
    // Landing kit files (CSS, JS, photographs) under public/assets.
    "/assets",
    // Schedule and job routes authenticate with CRON_SECRET, not a user session.
    "/api/internal",
    "/.well-known/workflow",
  ],
});

export async function proxy(request: NextRequest) {
  return gate(request);
}

export const config = {
  matcher: [
    "/((?!_next/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
