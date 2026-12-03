import { issueExportDownload } from "@posthumous/services";
import { NextResponse } from "next/server";
import { handle } from "@/lib/api";

/**
 * Redirects to a 15-minute signed URL for a READY archive. The URL is never logged, and no-referrer stops it leaking
 * through a Referer header. Authority and consent are rechecked on every call.
 */
export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string; exportId: string }> }) {
  const { subjectId, exportId } = await ctx.params;
  return handle(request, async (actor) => {
    const { download } = await issueExportDownload(actor, subjectId, exportId);
    const response = NextResponse.redirect(download.url, 302);
    response.headers.set("cache-control", "no-store");
    response.headers.set("referrer-policy", "no-referrer");
    return response;
  });
}
