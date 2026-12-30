import { completeUpload } from "@posthumous/services";
import { start } from "workflow/api";
import { ingestAsset } from "../../../../../../../workflows/ingest-asset";
import { handle, json, problem, readJson } from "@/lib/api";

// The server reads the whole object to hash it, and uploads may be up to 2 GB.
export const maxDuration = 300;

/**
 * Completes the multipart upload. The server hashes the stored object, then starts ingest-asset, which checks
 * the file's type, moves it out of quarantine and queues it for review. Repeating this call is safe: a completed
 * upload returns the same asset and the workflow is started again.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(request, async (actor) => {
    const body = await readJson(request);
    const done = await completeUpload(actor, id, body);
    try {
      await start(ingestAsset, [
        { workspaceId: done.workspaceId, subjectId: done.subjectId, assetId: done.asset.id, uploadId: done.uploadId },
      ]);
    } catch {
      console.info("upload.complete", "ingest_start_failed");
      return problem(500, "ingest_start_failed");
    }
    return json(done.asset);
  });
}
