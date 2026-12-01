import { peekInvitation } from "@posthumous/services";
import { PeekInvitationRequestSchema } from "@posthumous/contracts";
import { json, problem, readJson } from "@/lib/api";

export async function POST(request: Request) {
  try {
    const raw = await readJson(request);
    const body = PeekInvitationRequestSchema.parse(raw);
    const preview = await peekInvitation(body);
    if (!preview) return problem(404, "invitation_not_valid");
    return json(preview);
  } catch {
    return problem(404, "invitation_not_valid");
  }
}