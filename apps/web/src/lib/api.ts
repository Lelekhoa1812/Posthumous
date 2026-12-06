import { resolveAccount } from "@posthumous/db";
import { ServiceError, type ServiceActor } from "@posthumous/services";
import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { auth } from "./auth/server";

const STATUS: Record<string, number> = {
  invalid: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  idempotency_mismatch: 422,
  step_up_required: 401,
  rate_limited: 429,
};

const NO_STORE = { "cache-control": "no-store" };
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function expectedOrigin(request: Request): string | null {
  try {
    const url = new URL(request.url);
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = forwardedHost || request.headers.get("host")?.trim() || url.host;
    if (!host) return null;
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const proto = forwardedProto || url.protocol.replace(/:$/, "").toLowerCase();
    if (proto !== "http" && proto !== "https") return null;
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return null;
  }
}

/**
 * Rejects cross-origin mutating requests to `/api/v1/**` with 403 `cross_origin_forbidden`.
 * Allows non-browser/test requests that send neither `Origin` nor `Sec-Fetch-Site`.
 */
export function checkSameOrigin(request: Request): NextResponse | null {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return null;

  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return problem(403, "cross_origin_forbidden");
  }
  if (!pathname.startsWith("/api/v1/")) return null;

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  const origin = request.headers.get("origin")?.trim();

  if (!secFetchSite && !origin) return null;

  if (secFetchSite === "cross-site") {
    return problem(403, "cross_origin_forbidden");
  }

  if (origin) {
    let parsedOrigin: string;
    try {
      const parsed = new URL(origin);
      if (parsed.origin === "null") return problem(403, "cross_origin_forbidden");
      parsedOrigin = parsed.origin;
    } catch {
      return problem(403, "cross_origin_forbidden");
    }
    const expected = expectedOrigin(request);
    if (!expected || parsedOrigin !== expected) {
      return problem(403, "cross_origin_forbidden");
    }
  }

  return null;
}

export class Unauthenticated extends Error {}

/** API routes return 401 instead of redirecting; identity comes only from the Neon Auth session. */
export async function apiActor(request: Request): Promise<ServiceActor> {
  const { data, error } = await auth.getSession();
  const user = data?.user;
  if (error || !user?.id) throw new Unauthenticated();
  const accountId = await resolveAccount({
    issuer: process.env.NEON_AUTH_BASE_URL ?? "",
    sub: user.id,
    email: user.email ?? null,
    name: user.name ?? null,
  });
  const rawSessionId = typeof data?.session?.id === "string" && data.session.id.length > 0 ? data.session.id : undefined;
  // Derive a 64-hex SHA-256 fingerprint for session-bound step-up (B01.4); never expose or log the raw session id.
  const sessionFingerprint = rawSessionId ? createHash("sha256").update(rawSessionId).digest("hex") : undefined;
  return {
    accountId,
    traceId: request.headers.get("x-request-id") ?? randomUUID(),
    ...(sessionFingerprint ? { sessionFingerprint } : {}),
  };
}

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function problem(status: number, code: string): NextResponse {
  return NextResponse.json({ error: code }, { status, headers: NO_STORE });
}

/** Maps service errors to HTTP. Unknown errors become a 500 with no detail, so nothing sensitive leaks. */
export async function handle(request: Request, fn: (actor: ServiceActor) => Promise<NextResponse>): Promise<NextResponse> {
  const originBlocked = checkSameOrigin(request);
  if (originBlocked) return originBlocked;
  try {
    const actor = await apiActor(request);
    return await fn(actor);
  } catch (err) {
    if (err instanceof Unauthenticated) return problem(401, "unauthenticated");
    if (err instanceof ServiceError) {
      if (err.reasons && err.reasons.length > 0) {
        return NextResponse.json(
          { error: err.message, reasons: err.reasons },
          { status: STATUS[err.code] ?? 400, headers: NO_STORE },
        );
      }
      return problem(STATUS[err.code] ?? 400, err.message);
    }
    if (err instanceof ZodError) return problem(400, "invalid_request");
    console.error("api_error", { name: err instanceof Error ? err.name : "unknown" });
    return problem(500, "internal_error");
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ServiceError("invalid", "invalid_json");
  }
}

export function idempotencyKey(request: Request): string | undefined {
  const key = request.headers.get("idempotency-key");
  return key && /^[A-Za-z0-9_-]{8,128}$/.test(key) ? key : undefined;
}
