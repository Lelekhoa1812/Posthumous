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
    let exportsResult = { expired: 0, failed: 0 };
    let exportsError = false;
    try {
      exportsResult = await expireDueExports();
      console.info("export-expiry", exportsResult.expired, exportsResult.failed);
    } catch {
      exportsError = true;
      console.info("export-expiry", "failed");
    }
    const status = exportsError || exportsResult.failed > 0 ? 500 : 200;
    return Response.json(
      {
        ...result,
        exportsExpired: exportsResult.expired,
        exportsFailed: exportsResult.failed,
        ...(exportsError ? { exportsError: true } : {}),
      },
      { status, headers: { "cache-control": "no-store" } },
    );
  } catch {
    console.info("lease-sweep", "failed");
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
