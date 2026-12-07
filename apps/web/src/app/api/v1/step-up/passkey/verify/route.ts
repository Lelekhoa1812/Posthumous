import { finishPasskeyStepUp } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

/** Verifies a passkey assertion. A valid assertion grants the same 10-minute step-up as the emailed code. */
export async function POST(request: Request) {
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({ key: `passkeys:step-up-verify:${actor.accountId}`, limit: 30, windowSec: 300 });
    if (limited) return limited;
    return json(await finishPasskeyStepUp(actor, await readJson(request)));
  });
}
