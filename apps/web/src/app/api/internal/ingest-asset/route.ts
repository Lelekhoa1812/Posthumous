import { connection } from "next/server";
import { start } from "workflow/api";
import { ingestAsset, type IngestAssetInput } from "../../../../../workflows/ingest-asset";
import { cronAuthorized } from "../cron-auth";

export const maxDuration = 30;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isInput(value: unknown): value is IngestAssetInput {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    typeof body.workspaceId === "string" &&
    typeof body.subjectId === "string" &&
    typeof body.assetId === "string" &&
    typeof body.uploadId === "string" &&
    UUID_RE.test(body.workspaceId) &&
    UUID_RE.test(body.subjectId) &&
    UUID_RE.test(body.assetId) &&
    UUID_RE.test(body.uploadId)
  );
}

export async function POST(request: Request) {
  await connection();
  if (!cronAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_body" }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  if (!isInput(body)) {
    return Response.json({ error: "invalid_body" }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  try {
    const run = await start(ingestAsset, [body]);
    return Response.json({ runId: run.runId }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.info("ingest-asset", "start_failed");
    return Response.json({ error: "start_failed" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
