/** After an abstain or a partial answer, offer a way to ask the same question in other words. */
export function askDifferentlyVisible(outcome: string | undefined, status: string, phase: string): boolean {
  if (status !== "answered" || phase !== "ready") return false;
  return outcome === "ABSTAIN" || outcome === "PARTIAL";
}

/** Keep the previous question in the composer so the listener can rephrase it. */
export function askDifferentlyDraft(asked: string): string {
  return asked.trim();
}
