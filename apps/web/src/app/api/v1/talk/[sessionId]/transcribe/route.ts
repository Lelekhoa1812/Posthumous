import { transcribeTalk } from "@posthumous/services";
import { handle, json, problem } from "@/lib/api";

const MAX_BYTES = 2 * 1024 * 1024;

export async function POST(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/transcribe">) {
  const { sessionId } = await ctx.params;
  const locale = new URL(request.url).searchParams.get("locale") === "vi" ? "vi" : "en";
  const contentType = request.headers.get("content-type") ?? "";
  return handle(request, async (actor) => {
    const claimed = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(claimed) && claimed > MAX_BYTES) return problem(400, "audio_too_large");
    const bytes = new Uint8Array(await request.arrayBuffer());
    return json(await transcribeTalk(actor, sessionId, bytes, contentType, locale));
  });
}
