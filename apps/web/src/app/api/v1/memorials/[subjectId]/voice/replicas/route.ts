import { createVoiceReplica, ensureSpeakerVerifier } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

/** Cloning plus the round-trip quality check takes up to about two minutes. */
export const maxDuration = 300;

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/voice/replicas">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = (await readJson(request)) as { displayName: string; language: "en" | "vi" | "multi" };
    await ensureSpeakerVerifier();
    return json(
      await createVoiceReplica(
        actor,
        { subjectId, displayName: body.displayName, language: body.language },
        { idempotencyKey: idempotencyKey(request) },
      ),
      201,
    );
  });
}
