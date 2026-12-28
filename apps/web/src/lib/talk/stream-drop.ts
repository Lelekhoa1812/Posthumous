/** A drop before the server accepted the question is a network failure. After accept, the outcome is unknown. */
export function streamDropIssue(accepted: boolean): "network" | "turn_unknown" {
  return accepted ? "turn_unknown" : "network";
}
