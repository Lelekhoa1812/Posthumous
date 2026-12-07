import { revokePasskey } from "@posthumous/services";
import { handle } from "@/lib/api";
import { NextResponse } from "next/server";

/** Revokes one of the account's passkeys. Needs a fresh step-up. */
export async function DELETE(request: Request, ctx: { params: Promise<{ passkeyId: string }> }) {
  const { passkeyId } = await ctx.params;
  return handle(request, async (actor) => {
    await revokePasskey(actor, passkeyId);
    return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  });
}
