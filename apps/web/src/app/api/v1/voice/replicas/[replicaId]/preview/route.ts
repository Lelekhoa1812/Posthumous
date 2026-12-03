import { TONE_PREVIEW_IDS, VoicePreviewIdSchema } from "@posthumous/contracts";
import { previewVoice } from "@posthumous/services";
import { NextResponse } from "next/server";
import { handle, problem } from "@/lib/api";

export const maxDuration = 60;

/** Speaks one fixed preview line (`?line=greeting&lang=en`). The response header marks the audio as AI-generated. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]/preview">) {
  const { replicaId } = await ctx.params;
  const url = new URL(request.url);
  const line = VoicePreviewIdSchema.safeParse(url.searchParams.get("line"));
  const lang = url.searchParams.get("lang") === "vi" ? "vi" : "en";
  if (!line.success) return problem(400, "invalid_line");
  if ((TONE_PREVIEW_IDS as readonly string[]).includes(line.data) && lang !== "vi") return problem(400, "invalid_line");
  return handle(request, async (actor) => {
    const out = await previewVoice(actor, { replicaId, previewId: line.data, language: lang });
    // Provenance headers (x-ai-generated, x-ai-generator, content-credentials, ...) come from the service, which tags the bytes too.
    const headers: Record<string, string> = {
      "content-type": out.mime,
      "cache-control": "private, no-store",
      ...out.headers,
    };
    if (out.playbackToken) headers["x-playback-token"] = out.playbackToken;
    return new NextResponse(Buffer.from(out.bytes), { headers });
  });
}
