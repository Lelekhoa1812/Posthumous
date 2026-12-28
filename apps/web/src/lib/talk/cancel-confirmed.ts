export function cancelConfirmed(ok: boolean, status?: unknown): boolean {
  return ok === true && status === "cancelled";
}
