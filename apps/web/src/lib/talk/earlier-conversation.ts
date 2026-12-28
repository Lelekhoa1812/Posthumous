import type { Exchange } from "./restored-exchanges";

/** Marks lines already on screen so a new conversation can keep them, read-only. */
export function markEarlierConversation(exchanges: readonly Exchange[]): Exchange[] {
  return exchanges.map((item) => ({ ...item, earlier: true }));
}

/** Earlier lines stay in front of the new conversation. */
export function mergeEarlierConversation(earlier: readonly Exchange[], restored: readonly Exchange[]): Exchange[] {
  return [...earlier, ...restored];
}

/** True when this visit has not asked yet, even if earlier lines stay on screen. */
export function thisVisitEmpty(exchanges: readonly Exchange[]): boolean {
  return exchanges.every((item) => item.earlier);
}

/** The last answered line from this visit. Earlier lines stay on screen and do not count. */
export function thisVisitAnswered(exchanges: readonly Exchange[]): Exchange | undefined {
  return [...exchanges].reverse().find((item) => item.status === "answered" && !item.earlier);
}
