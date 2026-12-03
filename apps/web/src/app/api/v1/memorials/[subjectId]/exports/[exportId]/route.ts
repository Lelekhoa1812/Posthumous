import { getExport } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string; exportId: string }> }) {
  const { subjectId, exportId } = await ctx.params;
  return handle(request, async (actor) => json({ export: await getExport(actor, subjectId, exportId) }));
}
