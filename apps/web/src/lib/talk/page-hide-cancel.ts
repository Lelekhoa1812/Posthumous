/** True when leaving the page should cancel a turn that is still being answered. */
export function pageHideCancelsTurn(phase: string): boolean {
  return phase === "thinking";
}

/** Page hide stops playback unless a restore lookup is still finishing a dropped answer. */
export function stopVoiceOnPageHide(restoring: boolean): boolean {
  return restoring !== true;
}
