export const DEFAULT_RETURN_PATH = "/app";

/** Where to go after sign-in. Only same-origin app and invite paths; anything else goes to the app home. */
export function safeReturnPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 512) return DEFAULT_RETURN_PATH;
  if (!raw.startsWith("/") || raw.startsWith("//") || /[\\\s\u0000-\u001f]/.test(raw)) return DEFAULT_RETURN_PATH;
  const allowed = raw === "/app" || raw.startsWith("/app/") || raw.startsWith("/invite/");
  return allowed ? raw : DEFAULT_RETURN_PATH;
}

export function authHref(page: "/auth/sign-in" | "/auth/sign-up", returnTo: string): string {
  return returnTo === DEFAULT_RETURN_PATH ? page : `${page}?redirect=${encodeURIComponent(returnTo)}`;
}
