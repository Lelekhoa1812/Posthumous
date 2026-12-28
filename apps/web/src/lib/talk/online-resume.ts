/** True when a dropped connection has returned and the listener can try the failed question again. */
export function onlineResumeReady(issue: string | null, online: boolean, phase: string, askAgainOffered = true): boolean {
  return issue === "network" && online === true && phase === "ready" && askAgainOffered === true;
}
