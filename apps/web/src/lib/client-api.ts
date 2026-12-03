export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; reasons?: string[] };

/** Same-origin JSON call to /api/v1. Mutations carry a fresh Idempotency-Key so a double click cannot repeat them. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<ApiResult<T>> {
  const { json, headers, ...rest } = init;
  const method = (rest.method ?? (json === undefined ? "GET" : "POST")).toUpperCase();
  const h = new Headers(headers);
  if (json !== undefined) h.set("content-type", "application/json");
  if (method !== "GET" && !h.has("idempotency-key")) h.set("idempotency-key", crypto.randomUUID());
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      ...rest,
      method,
      headers: h,
      body: json === undefined ? rest.body : JSON.stringify(json),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: 0, code: "offline" };
  }
  const type = res.headers.get("content-type") ?? "";
  const body = type.includes("application/json") ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const failure = body as { error?: string; reasons?: string[] } | null;
    return { ok: false, status: res.status, code: failure?.error ?? "error", reasons: failure?.reasons };
  }
  return { ok: true, data: body as T };
}
