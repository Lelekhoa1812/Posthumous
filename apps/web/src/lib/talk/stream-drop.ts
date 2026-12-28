/** A dropped talk-room stream is a network failure, whether or not the server had already accepted the question. */
export function streamDropIssue(accepted: boolean): "network" {
  void accepted;
  return "network";
}
