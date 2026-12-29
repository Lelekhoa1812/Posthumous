import { listUploadParts, signUploadParts } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";

/** Lists the parts the server already holds, so a resumed client can skip them. Carries no URL. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(request, async (actor) => json(await listUploadParts(actor, id)));
}

/** Signs short-lived PUT URLs for the requested parts. Each URL is bound to that part's exact byte length. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(request, async (actor) => {
    const body = await readJson(request);
    return json(await signUploadParts(actor, id, body));
  });
}
