import { beginPasskeyStepUp } from "@posthumous/services";
import { handle, json } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

/** Starts a step-up with an enrolled passkey. Returns WebAuthn request options and a one-use challenge id. */
export async function POST(request: Request) {
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({ key: `passkeys:step-up:${actor.accountId}`, limit: 20, windowSec: 300 });
    if (limited) return limited;
    return json(await beginPasskeyStepUp(actor));
  });
}
