/** True while the room is opening or a question is being answered. */
export function talkRoomBusy(phase: string): boolean {
  return phase === "opening" || phase === "thinking";
}
