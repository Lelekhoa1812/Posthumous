import { prefetchTalkContext } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

export const maxDuration = 15;

/**
 * Read-only speculative retrieval warm-up for an open talk session (`T7`).
 * Runs zero LLM calls, stores the warm pack strictly in ephemeral server RAM (8 s TTL),
 * and never returns subject content or evidence text to the browser.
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
    const result = await prefetchTalkContext(actor, sessionId, body, {
      signal: request.signal,
    });
    return json(result, 200);
  });
}
