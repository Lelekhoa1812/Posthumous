import { setVisitMemory, visitMemory } from "@posthumous/services";
import { z } from "zod";
import { handle, json, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

const SessionIdSchema = z.string().uuid();
const BodySchema = z.strictObject({ remember: z.boolean() });

/**
 * A listener's own choice to be remembered on this memorial, and what they asked on earlier visits. Ownership of the
 * session is checked inside `withActor`; another account's session answers 404. Nothing here is logged.
 */
export async function GET(request: Request, ctx: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => json(await visitMemory(actor, SessionIdSchema.parse(sessionId))));
}

export async function POST(request: Request, ctx: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({ key: `talk:memory:${actor.accountId}`, limit: 30, windowSec: 60 });
    if (limited) return limited;
    const body = BodySchema.parse(await readJson(request));
    return json(await setVisitMemory(actor, SessionIdSchema.parse(sessionId), body.remember));
  });
}
