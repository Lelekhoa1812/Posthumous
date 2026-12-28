import { idleOfflineNotice } from "./idle-offline";

const OFFLINE_PHASES = new Set(["opening", "ready", "listening", "thinking"]);

/** True when the browser is offline and the room should say so, including while opening, thinking, or listening. */
export function roomOfflineNotice(online: boolean, phase: string, issue: string | null): boolean {
  if (idleOfflineNotice(online, phase, issue)) return true;
  return online === false && !issue && OFFLINE_PHASES.has(phase);
}

/** A new ask must not start while the browser is offline. */
export function offlineAskBlocked(online: boolean): boolean {
  return online === false;
}
