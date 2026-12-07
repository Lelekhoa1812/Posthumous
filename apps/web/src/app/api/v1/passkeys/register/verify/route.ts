import { finishPasskeyRegistration } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

/** Verifies the browser's credential creation response and stores the passkey. The challenge is consumed once. */
export async function POST(request: Request) {
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({ key: `passkeys:register-verify:${actor.accountId}`, limit: 20, windowSec: 300 });
    if (limited) return limited;
    return json(await finishPasskeyRegistration(actor, await readJson(request)), 201);
  });
}
