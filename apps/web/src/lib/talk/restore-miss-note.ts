/** After a restore lookup misses, clear restore-speech notes so recovery is not still claimed. */
export function restoreMissNote(current: string, stale: readonly string[]): string {
  return stale.includes(current) ? "" : current;
}
