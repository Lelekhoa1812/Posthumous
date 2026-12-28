/** True when a listener action note should stay visible while the room is thinking or restoring. */
export function thinkingNoteVisible(note: string, allowed: readonly string[]): boolean {
  return allowed.some((item) => note === item || note.startsWith(`${item} `));
}
