/** Ask again after a stop or a request conflict. A conflict needs a new request id. */
export function askAgainVisible(issue: string | null, hasFailed: boolean, phase: string): boolean {
  if (!hasFailed || phase !== "ready") return false;
  return issue === "turn_cancelled" || issue === "turn_cancel_unconfirmed" || issue === "request_conflict";
}
