/** Visible speaker name for one transcript turn. */
export function transcriptSpeaker(role: "asked" | "reply", you: string, person: string): string {
  return role === "asked" ? you : person;
}
