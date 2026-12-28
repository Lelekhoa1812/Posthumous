/** True when the listener is idle and the browser is offline, so the room can say so before they ask. */
export function idleOfflineNotice(online: boolean, phase: string, issue: string | null): boolean {
  return online === false && phase === "ready" && !issue;
}
