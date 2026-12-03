import { NextResponse } from "next/server";
import { speakerClip } from "@posthumous/services";
import { handle } from "@/lib/api";

/**
 * A few seconds of one voice in the keeper's own take, so they can hear who it is. `?speaker=<label>`.
 * This is ORIGINAL recorded audio, not synthesis, so it must never carry AI provenance headers (ADR 0007 provenance amendment).
 */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/voice/samples/[sampleId]/speaker-clip">) {
  const { sampleId } = await ctx.params;
  return handle(request, async (actor) => {
    const speaker = new URL(request.url).searchParams.get("speaker") ?? "";
    const clip = await speakerClip(actor, { sampleId, speaker });
    return new NextResponse(Buffer.from(clip.bytes), {
      status: 200,
      headers: { "content-type": clip.mime, "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  });
}
