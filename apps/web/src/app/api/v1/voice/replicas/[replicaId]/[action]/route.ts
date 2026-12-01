import { activateVoice, suspendVoice } from "@posthumous/services";
import { handle, json, problem } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]/[action]">) {
  const { replicaId, action } = await ctx.params;
  if (action !== "activate" && action !== "suspend") return problem(404, "not_found");
  return handle(request, async (actor) =>
    json(action === "activate" ? await activateVoice(actor, { replicaId }) : await suspendVoice(actor, { replicaId })),
  );
}
