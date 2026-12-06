import type { StoriesCopy } from "@/lib/i18n/stories";
import { storyError } from "@/lib/i18n/stories";

export async function postJson(
  url: string,
  body: unknown,
  key?: string,
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const idempotencyKey =
    key || (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : undefined);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: "failed" };
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
      ? (data as { error: string }).error
      : "failed";
    return { ok: false, error: code };
  }
  return { ok: true, data };
}

export async function getJson(url: string): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
  } catch {
    return { ok: false, error: "failed" };
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
      ? (data as { error: string }).error
      : "failed";
    return { ok: false, error: code };
  }
  return { ok: true, data };
}

export function errorSentence(copy: StoriesCopy, code: string): string {
  return storyError(copy, code);
}
