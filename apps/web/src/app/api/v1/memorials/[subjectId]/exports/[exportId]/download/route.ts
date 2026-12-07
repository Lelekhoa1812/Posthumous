import { issueExportDownload } from "@posthumous/services";
import { NextResponse } from "next/server";
import { handle } from "@/lib/api";

/**
 * Issues a 15-minute signed download URL for a READY archive via POST so `handle()` enforces
 * `checkSameOrigin()` CSRF protection on this audited state-changing operation.
 * The signed URL is never logged, and `no-referrer` stops it leaking through a `Referer` header.
 */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; exportId: string }> }) {
  const { subjectId, exportId } = await ctx.params;
  return handle(request, async (actor) => {
    const { download, requestId } = await issueExportDownload(actor, subjectId, exportId);
    return NextResponse.json(
      { download, requestId },
      {
        status: 200,
        headers: {
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
        },
      },
    );
  });
}

/** Rejects GET requests so signed archive links cannot be triggered via cross-origin navigations or `<img>` tags. */
export async function GET() {
  return NextResponse.json(
    { error: "method_not_allowed" },
    {
      status: 405,
      headers: {
        allow: "POST",
        "cache-control": "no-store",
      },
    },
  );
}
