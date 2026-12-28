import { isStoppedExchange } from "./stop-waiting";

/** Inline note for a failed talk-room question. Stopped questions already have their own mark. */
export function failedExchangeNote(
  status: string,
  code: string | null,
  errors: Record<string, string>,
  fallback: string,
): string | null {
  if (status !== "failed" || !code || isStoppedExchange(code)) return null;
  return errors[code] ?? fallback;
}
