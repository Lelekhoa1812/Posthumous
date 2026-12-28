export type StopWaitingCode =
  | "turn_cancelled"
  | "turn_cancel_unconfirmed"
  | "turn_stopped"
  | "turn_stop_unconfirmed";

/** How a waiting talk-room exchange looks after the listener stops it. */
export function stopWaitingExchange(
  lineCount: number,
  confirmed: boolean,
): { status: "failed"; code: StopWaitingCode } {
  if (lineCount > 0) {
    return { status: "failed", code: confirmed ? "turn_stopped" : "turn_stop_unconfirmed" };
  }
  return { status: "failed", code: confirmed ? "turn_cancelled" : "turn_cancel_unconfirmed" };
}

/** True when the exchange was stopped, with or without a partial reply. */
export function isStoppedExchange(code: string | null): boolean {
  return (
    code === "turn_cancelled" ||
    code === "turn_cancel_unconfirmed" ||
    code === "turn_stopped" ||
    code === "turn_stop_unconfirmed"
  );
}

/** Copy and quote stay available for a stopped reply that already has lines. Crisis wording stays closed. */
export function stoppedReplyActionsOpen(status: string, code: string | null, safety: string, lineCount = 0): boolean {
  if (safety === "CRISIS") return false;
  if (status === "answered") return true;
  if (status === "waiting" && lineCount > 0) return true;
  return status === "failed" && (code === "turn_stopped" || code === "turn_stop_unconfirmed" || code === "network" || code === "turn_unknown");
}

/** Hear again stays open for verified spoken lines after an unknown or network drop. Crisis wording stays closed. */
export function hearAgainVisible(status: string, code: string | null, safety: string, lineCount = 0): boolean {
  if (safety === "CRISIS") return false;
  if (status === "answered") return true;
  if (status === "waiting" && lineCount > 0) return true;
  return status === "failed" && (code === "turn_unknown" || code === "network");
}
