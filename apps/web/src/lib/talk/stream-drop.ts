/** A drop before the server accepted the question is a network failure. After accept, the outcome is unknown. */
export function streamDropIssue(accepted: boolean): "network" | "turn_unknown" {
  return accepted ? "turn_unknown" : "network";
}

/** If the stream ends with no answer and no named code, an accepted turn is unknown. */
export function missingAnswerIssue(accepted: boolean, code: string | null): string {
  if (code) return code;
  return accepted ? "turn_unknown" : "turn_failed";
}
