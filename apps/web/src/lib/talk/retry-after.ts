/** Whole seconds from a Retry-After header, or `fallback` when the header is missing or not a positive number. */
export function retryAfterSeconds(header: string | null, fallback = 60): number {
  if (header == null || header.trim() === "") return fallback;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return fallback;
  return Math.max(1, Math.ceil(seconds));
}
