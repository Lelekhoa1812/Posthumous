/** How long a callee has, after its deadline aborts it, to hand back a reply it already holds. */
export const DEADLINE_GRACE_MS = 150;

export function withDeadline<T>(ms: number, signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  if (signal?.aborted) controller.abort();
  const onParent = () => controller.abort();
  signal?.addEventListener("abort", onParent, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let grace: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      // Aborting lets the callee settle with what it already holds (a hedged call returns its held reply). The rejection
      // waits a moment so that reply can win the race; without the grace the deadline always beat it.
      grace = setTimeout(() => reject(new Error("deadline")), DEADLINE_GRACE_MS);
    }, ms);
  });
  return Promise.race([run(controller.signal), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
    if (grace) clearTimeout(grace);
    signal?.removeEventListener("abort", onParent);
  });
}
