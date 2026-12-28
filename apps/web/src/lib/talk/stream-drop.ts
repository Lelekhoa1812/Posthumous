/** A drop before the server accepted the question is a network failure. After accept, the outcome is unknown. */
export function streamDropIssue(accepted: boolean): "network" | "turn_unknown" {
  return accepted ? "turn_unknown" : "network";
}

/** If the stream ends with no answer and no named code, an accepted turn is unknown. */
export function missingAnswerIssue(accepted: boolean, code: string | null): string {
  if (code) return code;
  return accepted ? "turn_unknown" : "turn_failed";
}

/** Stop is for work still in flight. A restore lookup of a finished drop is not cancelled. */
export function stopAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** A restore lookup is still finishing the previous question. A new ask waits until it ends. */
export function askAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** A hung restore lookup must not keep the room in thinking with Stop disabled. */
export const RESTORE_LOOKUP_MS = 4_000;
