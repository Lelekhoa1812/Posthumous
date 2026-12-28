export function thinkingElapsedSeconds(startedAt: number, now: number): number {
  if (!Number.isFinite(startedAt) || !Number.isFinite(now) || now <= startedAt) return 0;
  return Math.floor((now - startedAt) / 1000);
}

export function thinkingStatus(base: string, seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 1) return base;
  return `${base} ${Math.floor(seconds)}s`;
}
