import { reconcileVoiceReplicas } from "@posthumous/services";
import { connection } from "next/server";
import { cronAuthorized } from "../cron-auth";

export const maxDuration = 60;

/** Each replica can take several provider calls, so a run repairs a few and the next run continues. */
const PER_RUN = 5;

export async function POST(request: Request) {
  await connection();
  if (!cronAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  try {
    const result = await reconcileVoiceReplicas({ limit: PER_RUN });
    console.info("voice-reconcile", result.interrupted, result.purged, result.orphansRemoved, result.held);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch {
    console.info("voice-reconcile", "failed");
    return Response.json({ error: "reconcile_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
