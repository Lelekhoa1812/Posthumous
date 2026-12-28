/** True when the room is still waiting and elapsed seconds should stay visible. */
export function waitElapsedVisible(display: string, thinking: string, answering: string): boolean {
  return display === thinking || display === answering;
}
