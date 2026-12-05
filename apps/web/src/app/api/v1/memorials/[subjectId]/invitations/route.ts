import { createFamilyInvitation, revokeInvitation } from "@posthumous/services";
import { FamilyInviteCreateRequestSchema, RevokeInvitationRequestSchema } from "@posthumous/contracts";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/invitations">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const raw = (await readJson(request)) as Record<string, unknown>;
    const body = FamilyInviteCreateRequestSchema.parse({ ...raw, subjectId });
    return json(
      await createFamilyInvitation(actor, body, { idempotencyKey: idempotencyKey(request) }),
      201,
    );
  });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/invitations">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const raw = (await readJson(request)) as Record<string, unknown>;
    const body = RevokeInvitationRequestSchema.parse({ ...raw, subjectId });
    return json(await revokeInvitation(actor, body, { idempotencyKey: idempotencyKey(request) }));
  });
}