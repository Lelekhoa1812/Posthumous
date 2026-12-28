/** Keep the ask controls on screen while the room is opening, including after Start again. */
export function talkChromeVisible(ended: boolean, sessionId: string | null, phase: string): boolean {
  if (ended) return false;
  return sessionId !== null || phase === "opening";
}
