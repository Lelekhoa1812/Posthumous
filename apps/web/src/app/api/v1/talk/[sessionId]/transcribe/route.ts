import { transcribeTalk } from "@posthumous/services";
import { handle, json, problem } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Reads the body with a running byte count. Content-length is only a fast refusal:
 * a body with no length is cut off as soon as it passes the cap, before it is buffered whole.
 */
async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
  const claimed = Number(request.headers.get("content-length"));
  if (Number.isFinite(claimed) && claimed > max) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    total += step.value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(step.value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function POST(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/transcribe">) {
  const { sessionId } = await ctx.params;
  const locale = new URL(request.url).searchParams.get("locale") === "vi" ? "vi" : "en";
  const contentType = request.headers.get("content-type") ?? "";
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({
      key: `talk:transcribe:${actor.accountId}`,
      limit: 30,
      windowSec: 60,
    });
    if (limited) return limited;
    const bytes = await readCapped(request, MAX_BYTES);
    if (!bytes) return problem(400, "audio_too_large");
    return json(await transcribeTalk(actor, sessionId, bytes, contentType, locale));
  });
}
