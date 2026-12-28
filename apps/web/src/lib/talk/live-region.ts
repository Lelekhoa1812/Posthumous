/** Text for a live region that stays mounted. Empty when the notice is not showing. */
export function liveStatusText(active: boolean, text: string): string {
  return active ? text : "";
}
