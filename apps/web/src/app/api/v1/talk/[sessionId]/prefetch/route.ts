import { waitUntil } from "@vercel/functions";
import { speculateTalkTurn } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

export const maxDuration = 15;

/**
 * Read-only speculative retrieval warm-up for an open talk session (`T7`), followed by a speculative
 * answer plan on the warm pack (owner decision 2026-12-09). Stores the pack and the plan promise strictly
 * in ephemeral server RAM and never returns subject content or evidence text to the browser.
 * `json()` sets `cache-control: no-store`.
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({
      key: `talk:prefetch:${actor.accountId}`,
      limit: 40,
      windowSec: 60,
    });
    if (limited) return limited;
    const body = await readJson(request);
    const result = await speculateTalkTurn(actor, sessionId, body, {
      signal: request.signal,
      // The speculative plan outlives this response, so the function stays up until it settles.
      keepAlive: (pending) => waitUntil(pending),
    });
    return json(result, 200);
  });
}
