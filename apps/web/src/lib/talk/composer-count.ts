export const COMPOSER_MAX = 500;

/** Characters left in the composer. Never negative. */
export function composerRemaining(length: number, max = COMPOSER_MAX): number {
  if (!Number.isFinite(length) || !Number.isFinite(max)) return 0;
  return Math.max(0, Math.floor(max) - Math.max(0, Math.floor(length)));
}

/** Show the remaining count only when the listener is near the cap. */
export function composerCountVisible(remaining: number, threshold = 50): boolean {
  if (!Number.isFinite(remaining) || !Number.isFinite(threshold)) return false;
  return remaining <= threshold;
}
