export function shouldFollowTranscript(
  view: { scrollY: number; innerHeight: number; scrollHeight: number },
  slack = 80,
): boolean {
  if (![view.scrollY, view.innerHeight, view.scrollHeight, slack].every(Number.isFinite)) return true;
  return view.scrollY + view.innerHeight >= view.scrollHeight - Math.max(0, slack);
}
