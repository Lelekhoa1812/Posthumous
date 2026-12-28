/** Ask again after a stop, a request conflict, an unknown outcome, or a network drop. Those need a new request id. */
export function askAgainVisible(issue: string | null, hasFailed: boolean, phase: string, transcribing = false, goodbyeNote = false, checkWords = false, originalOpening = false, currentNote = false): boolean {
  if (!hasFailed || phase !== "ready" || transcribing === true || goodbyeNote === true || checkWords === true || originalOpening === true || currentNote === true) return false;
  return (
    issue === "turn_cancelled" ||
    issue === "turn_cancel_unconfirmed" ||
    issue === "request_conflict" ||
    issue === "turn_unknown" ||
    issue === "network"
  );
}
