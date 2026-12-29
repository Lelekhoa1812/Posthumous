import { closeReport } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

/** Stewards close a report. Closing twice returns 409. */
export async function POST(request: Request, ctx: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await ctx.params;
  return handle(request, async (actor) => json(await closeReport(actor, { reportId }, { idempotencyKey: idempotencyKey(request) })));
}
