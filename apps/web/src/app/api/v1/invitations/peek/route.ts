import { peekInvitation } from "@posthumous/services";
import { PeekInvitationRequestSchema } from "@posthumous/contracts";
import { checkSameOrigin, json, problem, readJson } from "@/lib/api";
import { enforceRateLimit, hashClientIp } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const originBlocked = checkSameOrigin(request);
  if (originBlocked) return originBlocked;

  const limited = await enforceRateLimit({
    key: `invitations:peek:${hashClientIp(request)}`,
    limit: 20,
    windowSec: 60,
  });
  if (limited) return limited;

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