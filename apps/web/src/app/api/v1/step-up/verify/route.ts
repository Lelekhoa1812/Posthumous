import "@/lib/step-up-sender";
import { verifyStepUp } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";

/** Checks the emailed code. Five wrong tries lock the current code. A right code grants 10 minutes of step-up. */
export async function POST(request: Request) {
  return handle(request, async (actor) => json(await verifyStepUp(actor, await readJson(request))));
}
