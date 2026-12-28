import type { Exchange } from "./restored-exchanges";

/** Marks lines already on screen so a new conversation can keep them, read-only. */
export function markEarlierConversation(exchanges: readonly Exchange[]): Exchange[] {
  return exchanges.map((item) => ({ ...item, earlier: true }));
}

/** Earlier lines stay in front of the new conversation. */
export function mergeEarlierConversation(earlier: readonly Exchange[], restored: readonly Exchange[]): Exchange[] {
  return [...earlier, ...restored];
}
