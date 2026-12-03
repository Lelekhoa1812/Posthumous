import { failOwnExport, listExports, requestExport } from "@posthumous/services";
import { start } from "workflow/api";
import { buildSubjectExport } from "../../../../../../../workflows/build-export";
import { handle, idempotencyKey, json, problem } from "@/lib/api";
import { parseExportScopeBody } from "@/lib/export-body";

export const maxDuration = 30;

export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json({ exports: await listExports(actor, subjectId) }));
}

/** Requests an archive and starts the build job. 202 while the archive is built; poll the export for its state. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const scope = parseExportScopeBody(await request.text());
    const result = await requestExport(actor, subjectId, scope, { idempotencyKey: idempotencyKey(request) });
    try {
      await start(buildSubjectExport, [{ workspaceId: result.workspaceId, subjectId, exportId: result.export.id }]);
    } catch {
      // The job did not start, so the request would block new exports until it went stale. Record the failure now,
      // through the request role: failOwnExport moves only this caller's own REQUESTED export.
      await failOwnExport(actor, result.export.id, "build_failed").catch(() => undefined);
      console.info("export", "start_failed");
      return problem(503, "export_start_failed");
    }
    return json({ export: result.export, requestId: result.requestId }, 202);
  });
}
