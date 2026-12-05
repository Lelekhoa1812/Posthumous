import { issueTalkTranscribeToken } from "@posthumous/services";
import { handle, json } from "@/lib/api";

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
    const issued = await issueTalkTranscribeToken(actor, sessionId);
    return json(issued, 200);
  });
}
