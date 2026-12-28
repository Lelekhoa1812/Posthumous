/** True while the room is opening or a question is being answered. */
export function talkRoomBusy(phase: string, transcribing = false): boolean {
  return phase === "opening" || phase === "thinking" || transcribing === true;
}
