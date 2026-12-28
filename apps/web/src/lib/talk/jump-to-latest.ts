/** Show a jump control when the reader has left the end of the transcript. */
export function jumpToLatestVisible(following: boolean, exchangeCount: number): boolean {
  return following !== true && Number.isFinite(exchangeCount) && exchangeCount > 0;
}
