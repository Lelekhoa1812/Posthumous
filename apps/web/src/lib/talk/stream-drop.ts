/** A drop before the server accepted the question is a network failure. After accept, the outcome is unknown. */
export function streamDropIssue(accepted: boolean): "network" | "turn_unknown" {
  return accepted ? "turn_unknown" : "network";
}

/** If the stream ends with no answer and no named code, an accepted turn is unknown. */
export function missingAnswerIssue(accepted: boolean, code: string | null): string {
  if (code) return code;
  return accepted ? "turn_unknown" : "turn_failed";
}

/** Stop is for work still in flight. A restore lookup of a finished drop is not cancelled. */
export function stopAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** A restore lookup is still finishing the previous question. A new ask waits until it ends. */
export function askAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** Hands-free speech waits while a restore lookup is still finishing the previous question. */
export function speechAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** A possible interruption does not lower kept playback while a restore lookup is in flight. */
export function duckAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** The hands-free indicator does not say it is listening while a restore lookup is in flight. */
export function handsFreeListeningDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** The hands-free indicator does not say it is listening while hold-to-talk has muted it. */
export function handsFreeListeningDuringHoldMute(
  holdMicStarting: boolean,
  listening: boolean,
  holdTranscribing: boolean,
): boolean {
  return holdMicStarting !== true && listening !== true && holdTranscribing !== true;
}

/** While hold-to-talk has muted hands-free, the indicator colour is paused, not listening. */
export function handsFreeHoldMuteState(holdMuted: boolean, state: string): string {
  if (holdMuted === true && state === "listening") return "paused";
  return state;
}

/** Spoken words kept during a restore lookup are announced, so the listener knows they were not sent. */
export function announceKeptSpeechDuringRestore(restoring: boolean): boolean {
  return restoring === true;
}

/** Repair, complaint, and pause wait while a restore lookup is still finishing the previous question. */
export function repairAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** When the composer already has text, restore speech is not kept, and that is announced. */
export function announceDroppedSpeechDuringRestore(restoring: boolean, draftOccupied: boolean): boolean {
  return restoring === true && draftOccupied === true;
}

/** The restore lookup names that the previous answer is being recovered. */
export function restoreStatusVisible(restoring: boolean): boolean {
  return restoring === true;
}

/** The hands-free indicator names restore recovery, or a more specific restore note, while that lookup is in flight. */
export function handsFreeRestoreLine(restoring: boolean, thinking: string, recovering: string, note = ""): string {
  if (restoring !== true) return thinking;
  return note !== "" ? note : recovering;
}

/** Hands-free transcription is named as transcription until a question is already waiting. */
export function handsFreeIndicatorLine(
  restoring: boolean,
  waiting: boolean,
  thinking: string,
  recovering: string,
  transcribing: string,
  note = "",
): string {
  if (restoring === true) return note !== "" ? note : recovering;
  if (waiting === true) return thinking;
  return transcribing;
}

/** Speculative prefetch waits while a restore lookup is still finishing the previous question. */
export function prefetchAllowedDuringRestore(restoring: boolean): boolean {
  return restoring !== true;
}

/** A restore lookup may write only while that turn is current and the listener is still in the room. */
export function restoreWritesAllowed(turnCurrent: boolean, roomOpen: boolean): boolean {
  return turnCurrent === true && roomOpen === true;
}

/** A hung restore lookup must not keep the room in thinking with Stop disabled. */
export const RESTORE_LOOKUP_MS = 4_000;
