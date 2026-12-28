/** A new typed question or suggestion must not silently stop a waiting turn. */
export function waitingAskBlocked(phase: string): boolean {
  return phase === "thinking";
}
