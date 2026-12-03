import "@/lib/step-up-sender";
import { requestStepUp } from "@posthumous/services";
import { handle, json } from "@/lib/api";

/** Emails a new six-digit code to the signed-in account. Three codes per 15 minutes. */
export async function POST(request: Request) {
  return handle(request, async (actor) => json(await requestStepUp(actor)));
}
