/** Whole seconds from a Retry-After header, or `fallback` when the header is missing or not a positive number. */
export function retryAfterSeconds(header: string | null, fallback = 60): number {
  if (header == null || header.trim() === "") return fallback;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return fallback;
  return Math.max(1, Math.ceil(seconds));
}

/** Whole seconds left until the rate-limit wait ends. Zero when the wait is over. */
export function retryWaitRemainingSeconds(readyAt: number, now: number): number {
  if (!Number.isFinite(readyAt) || !Number.isFinite(now) || now >= readyAt) return 0;
  return Math.max(1, Math.ceil((readyAt - now) / 1000));
}

/** Visible remaining wait. Null when the wait is over. Not for the live region. */
export function retryWaitLabel(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds < 1) return null;
  return `${Math.floor(seconds)}s`;
}

/** Wait sentence while seconds remain; ready sentence once the listener can ask again. */
export function rateLimitStatus(waiting: string, ready: string, remaining: number): string {
  return remaining > 0 ? waiting : ready;
}
