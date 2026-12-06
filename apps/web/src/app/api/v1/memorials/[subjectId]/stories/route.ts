import { getStoryDesk, submitStory } from "@posthumous/services";
import { AddStoryRequestSchema } from "@posthumous/contracts";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

function parseOptionalNumber(raw: string | null): number | undefined {
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  const url = new URL(request.url);
  const limit = parseOptionalNumber(url.searchParams.get("limit"));
  const offset = parseOptionalNumber(url.searchParams.get("offset"));
  return handle(request, async (actor) =>
    json(
      await getStoryDesk(actor, subjectId, {
        ...(limit !== undefined ? { limit } : {}),
        ...(offset !== undefined ? { offset } : {}),
      }),
    ),
  );
}

export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = AddStoryRequestSchema.parse(await readJson(request));
    return json(await submitStory(actor, subjectId, body, { idempotencyKey: idempotencyKey(request) }), 201);
  });
}
