import { issueTalkTranscribeToken } from "@posthumous/services";
import { handle, json } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * Issues a single-use ElevenLabs Scribe v2 Realtime token scoped to an open talk session.
 * The ElevenLabs API key stays on the server; `json()` sets `cache-control: no-store`.
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({
      key: `talk:transcribe-token:${actor.accountId}`,
      limit: 30,
      windowSec: 60,
    });
    if (limited) return limited;
    const issued = await issueTalkTranscribeToken(actor, sessionId);
    return json(issued, 200);
  });
}
