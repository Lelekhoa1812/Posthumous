/** Put the failed question back in the composer when the draft is empty, so a retry still has the words. */
export function restoreFailedDraft(asked: string, currentDraft: string): string {
  if (currentDraft.trim().length > 0) return currentDraft;
  return asked;
}
