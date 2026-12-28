/** True when leaving the page should cancel a turn that is still being answered. */
export function pageHideCancelsTurn(phase: string): boolean {
  return phase === "thinking";
}
