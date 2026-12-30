import { getUploadFileLink } from "@posthumous/services";
import { NextResponse } from "next/server";
import { handle } from "@/lib/api";

export const maxDuration = 30;

/** Redirects to a short-lived link that saves the file. Access is checked on every request. */
export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string; assetId: string }> }) {
  const { subjectId, assetId } = await ctx.params;
  return handle(request, async (actor) => {
    const link = await getUploadFileLink(actor, subjectId, assetId);
    return NextResponse.redirect(link.url, { status: 303, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  });
}
