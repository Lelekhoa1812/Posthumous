import { connection } from "next/server";
import { cronAuthorized } from "../cron-auth";
import { expireDueExports, retryRetryableFailedErasures } from "@posthumous/services";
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
    // Expired export archives and orphaned export objects ride on this schedule: the Hobby plan limits cron jobs.
    let exportsResult = { expired: 0, failed: 0, orphansSwept: 0 };
    let exportsError = false;
    try {
      exportsResult = await expireDueExports();
      console.info("export-expiry", exportsResult.expired, exportsResult.failed, exportsResult.orphansSwept);
    } catch {
      exportsError = true;
      console.info("export-expiry", "failed");
    }
    // Retry transiently FAILED erasure runs in-place (migration 0042/0044).
    let erasuresResult = { scanned: 0, retried: 0, completed: 0, failed: 0 };
    let erasuresError = false;
    try {
      erasuresResult = await retryRetryableFailedErasures({ limit: 3 });
      console.info(
        "erasure-retry",
        erasuresResult.scanned,
        erasuresResult.retried,
        erasuresResult.completed,
        erasuresResult.failed,
      );
    } catch {
      erasuresError = true;
      console.info("erasure-retry", "failed");
    }
    const status =
      exportsError || exportsResult.failed > 0 || erasuresError || erasuresResult.failed > 0 ? 500 : 200;
    return Response.json(
      {
        ...result,
        exportsExpired: exportsResult.expired,
        exportsFailed: exportsResult.failed,
        orphansSwept: exportsResult.orphansSwept,
        ...(exportsError ? { exportsError: true } : {}),
        erasuresScanned: erasuresResult.scanned,
        erasuresRetried: erasuresResult.retried,
        erasuresCompleted: erasuresResult.completed,
        erasuresFailed: erasuresResult.failed,
        ...(erasuresError ? { erasuresError: true } : {}),
      },
      { status, headers: { "cache-control": "no-store" } },
    );
  } catch {
    console.info("lease-sweep", "failed");
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
