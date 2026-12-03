import { connection } from "next/server";
import { cronAuthorized } from "../cron-auth";
import { sweepLeases } from "../maintenance";

export const maxDuration = 60;

export async function POST(request: Request) {
  await connection();
  if (!cronAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  try {
    const result = await sweepLeases();
    console.info("lease-sweep", result.sessionsExpired, result.turnsFlagged, result.turnsClosed);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch {
    console.info("lease-sweep", "failed");
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
