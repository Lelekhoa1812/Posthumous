import { connection } from "next/server";
import { cronAuthorized } from "../cron-auth";
import { drainOutbox } from "../maintenance";

export const maxDuration = 60;

export async function POST(request: Request) {
  await connection();
  if (!cronAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  try {
    const result = await drainOutbox();
    console.info("outbox-drain", result.published, result.held);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch {
    console.info("outbox-drain", "failed");
    return Response.json({ error: "drain_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
