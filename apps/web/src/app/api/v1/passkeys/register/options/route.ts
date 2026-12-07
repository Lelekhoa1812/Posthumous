import { beginPasskeyRegistration } from "@posthumous/services";
import { handle, json } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

/** Starts passkey enrolment. Needs a fresh step-up. Returns WebAuthn creation options and a one-use challenge id. */
export async function POST(request: Request) {
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({ key: `passkeys:register:${actor.accountId}`, limit: 10, windowSec: 300 });
    if (limited) return limited;
    return json(await beginPasskeyRegistration(actor));
  });
}
