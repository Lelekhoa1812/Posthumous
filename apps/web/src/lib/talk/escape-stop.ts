/** True when Escape should stop a waiting turn. An open citation sheet keeps Escape for closing the sheet. */
export function escapeStopsTurn(phase: string, dialogOpen: boolean): boolean {
  return phase === "thinking" && dialogOpen !== true;
}
