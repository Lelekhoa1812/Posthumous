const UNAVAILABLE = [
  "The stories could not be searched just now. Please ask again in a moment.",
  "Lúc này chưa tra được các câu chuyện. Bạn có thể hỏi lại sau một chút.",
];

/** After a search that could not run, offer Ask again. A true abstain keeps Ask differently. */
export function unavailableAskAgainVisible(
  outcome: string | undefined,
  lines: readonly { text: string }[],
  phase: string,
  transcribing = false,
  goodbyeNote = false,
  checkWords = false,
  originalOpening = false,
  laterFailed = false,
  currentNote = false,
): boolean {
  if (outcome !== "ABSTAIN" || phase !== "ready" || transcribing === true || goodbyeNote === true || checkWords === true || originalOpening === true || laterFailed === true || currentNote === true) return false;
  return lines.some((line) => UNAVAILABLE.includes(line.text));
}
