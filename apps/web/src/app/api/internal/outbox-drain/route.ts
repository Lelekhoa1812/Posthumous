import { drainPendingExtractions } from "@posthumous/services";
import { connection } from "next/server";
import { cronAuthorized } from "../cron-auth";
import { drainOutbox } from "../maintenance";

export const maxDuration = 60;
/** Leave a 15 s safety margin under `maxDuration = 60` so sequential extractions do not overrun the cron. */
const EXTRACTION_BUDGET_MS = 45_000;

export async function POST(request: Request) {
  await connection();
  if (!cronAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  const startedAt = Date.now();
  try {
    const result = await drainOutbox();
    console.info("outbox-drain", result.published, result.held);
    let extraction = { scanned: 0, processed: 0, failed: 0 };
    let extractionError = false;
    try {
      const deadlineMs = startedAt + EXTRACTION_BUDGET_MS;
      extraction = await drainPendingExtractions({ limit: 3, deadlineMs });
      console.info("extract-claims-drain", extraction.scanned, extraction.processed, extraction.failed);
    } catch {
      extractionError = true;
      console.info("extract-claims-drain", "failed");
    }
    const status = extractionError || extraction.failed > 0 ? 500 : 200;
    return Response.json(
      {
        ...result,
        extractionScanned: extraction.scanned,
        extractionProcessed: extraction.processed,
        extractionFailed: extraction.failed,
        ...(extractionError ? { extractionError: true } : {}),
      },
      { status, headers: { "cache-control": "no-store" } },
    );
  } catch {
    console.info("outbox-drain", "failed");
    return Response.json({ error: "drain_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
