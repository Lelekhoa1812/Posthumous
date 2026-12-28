/** After an abstain, a partial answer, or a clarify, offer a way to ask the same question in other words. */
export function askDifferentlyVisible(outcome: string | undefined, status: string, phase: string, transcribing = false, goodbyeNote = false, checkWords = false, originalOpening = false, currentNote = false): boolean {
  if (status !== "answered" || phase !== "ready" || transcribing === true || goodbyeNote === true || checkWords === true || originalOpening === true || currentNote === true) return false;
  return outcome === "ABSTAIN" || outcome === "PARTIAL" || outcome === "CLARIFY";
}

/** Keep the previous question in the composer so the listener can rephrase it. */
export function askDifferentlyDraft(asked: string): string {
  return asked.trim();
}

/** Ask differently must not wipe a follow-up the listener already typed. */
export function askDifferentlyMayReplace(draft: string): boolean {
  return draft.trim().length === 0;
}
