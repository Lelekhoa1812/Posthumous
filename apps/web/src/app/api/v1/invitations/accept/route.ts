import { acceptFamilyInvitation } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";
import { AcceptFamilyInvitationRequestSchema } from "@posthumous/contracts";

export async function POST(request: Request) {
  return handle(request, async (actor) => {
    const body = AcceptFamilyInvitationRequestSchema.parse(await readJson(request));
    return json(
      await acceptFamilyInvitation(actor, body, { idempotencyKey: idempotencyKey(request) }),
      201,
    );
  });
}