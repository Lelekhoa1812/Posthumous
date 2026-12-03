import { connection } from "next/server";
import { cronAuthorized } from "../cron-auth";
import { expireDueExports } from "@posthumous/services";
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
    // Expired export archives ride on this schedule: the Hobby plan limits how many schedules a project has.
    const exports = await expireDueExports().catch(() => ({ expired: 0, failed: -1 }));
    console.info("export-expiry", exports.expired, exports.failed);
    return Response.json({ ...result, exportsExpired: exports.expired, exportsFailed: exports.failed }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.info("lease-sweep", "failed");
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
