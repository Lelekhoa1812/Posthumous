import { listPasskeys } from "@posthumous/services";
import { handle, json } from "@/lib/api";

/** Lists the signed-in account's active passkeys, and whether passkeys are configured on this deployment. */
export async function GET(request: Request) {
  return handle(request, async (actor) => json(await listPasskeys(actor)));
}
