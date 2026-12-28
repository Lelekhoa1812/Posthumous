/** Keep a talk session alive for another ttl after the listener asks. */
export function slideSessionExpiry(nowMs: number, ttlMinutes: number): Date {
  return new Date(nowMs + ttlMinutes * 60_000);
}
