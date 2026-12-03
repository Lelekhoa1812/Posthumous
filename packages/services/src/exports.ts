import {
  EXPORT_DOWNLOAD_TTL_SECONDS,
  EXPORT_IN_FLIGHT_STALE_MINUTES,
  ExportCountsSchema,
  ExportScopeSchema,
  ExportViewSchema,
  RequestExportRequestSchema,
  UuidSchema,
  type ExportCounts,
  type ExportDownload,
  type ExportScope,
  type ExportState,
  type ExportView,
  type RequestExportRequest,
} from "@posthumous/contracts";
import { sql, type Tx } from "@posthumous/db";
import { presignAttachmentGet } from "@posthumous/storage";
import { z } from "zod";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import type { ServiceActor, ServiceOpts } from "./types";

/** The row shape the view needs. Kept narrow so the mapping is testable without a database. */
export type ExportRowLike = {
  id: string;
  subject_id: string;
  state: string;
  scope_manifest: unknown;
  created_at: Date | string;
  finished_at: Date | string | null;
  expires_at: Date | string | null;
  byte_size: number | string | null;
  sha256: string | null;
  failure_code: string | null;
  object_key?: string | null;
  bucket?: string | null;
};

function asDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The state a requester sees. A READY archive past its lifetime reads EXPIRED even before a sweep changes the row. */
export function exportStateAt(row: Pick<ExportRowLike, "state" | "expires_at">, now: Date): ExportState {
  const expiresAt = asDate(row.expires_at);
  if (row.state === "READY" && expiresAt !== null && expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return row.state as ExportState;
}

/** Maps a stored row to what a requester may see. Storage keys and buckets are never part of the view. */
export function exportViewFrom(row: ExportRowLike, now: Date): ExportView {
  const stored = (row.scope_manifest ?? {}) as { scope?: unknown; counts?: unknown };
  const scope = ExportScopeSchema.safeParse(stored.scope);
  const counts = ExportCountsSchema.safeParse(stored.counts);
  return ExportViewSchema.parse({
    id: row.id,
    subjectId: row.subject_id,
    state: exportStateAt(row, now),
    scope: scope.success ? scope.data : ExportScopeSchema.parse({}),
    createdAt: (asDate(row.created_at) ?? now).toISOString(),
    finishedAt: asDate(row.finished_at)?.toISOString() ?? null,
    expiresAt: asDate(row.expires_at)?.toISOString() ?? null,
    byteSize: row.byte_size === null ? null : Number(row.byte_size),
    sha256: row.sha256,
    failureCode: row.failure_code,
    counts: counts.success ? (counts.data as ExportCounts) : null,
  });
}

export type DownloadDecision = { allow: true } | { allow: false; code: "export_not_ready" | "export_expired" };

/** Only a READY, unexpired archive with an object can be downloaded. Pure, so the rule is tested without storage. */
export function decideExportDownload(row: Pick<ExportRowLike, "state" | "expires_at" | "object_key" | "bucket">, now: Date): DownloadDecision {
  const state = exportStateAt(row, now);
  if (state === "EXPIRED") return { allow: false, code: "export_expired" };
  if (state !== "READY" || !row.object_key || !row.bucket) return { allow: false, code: "export_not_ready" };
  return { allow: true };
}

/** Consent past its expiry no longer authorises an export, even if the state still reads ACTIVE. */
export function exportConsentLive(consent: { state: string; expires_at: Date | string | null } | undefined, now: Date): boolean {
  if (!consent || consent.state !== "ACTIVE") return false;
  const expiresAt = asDate(consent.expires_at);
  return expiresAt === null || expiresAt.getTime() > now.getTime();
}

const DownloadRequestSchema = z.strictObject({ subjectId: UuidSchema, exportId: UuidSchema });

/**
 * Asks for a new archive of one subject. Authority is the ABAC `export` decision (SUBJECT, or EXECUTOR with a live
 * EXPORT grant), an ACTIVE `export` consent that has not expired, and a lifecycle that is not frozen or deleted. One
 * request may be in flight per subject; a request older than the stale window no longer blocks a new one.
 *
 * Returns the internal workspace id too, so the route can start the build job. The route strips it from the response.
 */
export async function requestExport(
  actor: ServiceActor,
  subjectId: string,
  scope: Partial<ExportScope> = {},
  opts?: ServiceOpts,
): Promise<{ export: ExportView; requestId: string; workspaceId: string }> {
  const input: RequestExportRequest = RequestExportRequestSchema.parse({ subjectId, scope });

  return runMutation(
    actor,
    input,
    RequestExportRequestSchema,
    opts,
    { route: "exports.request", auditAction: "export.requested", targetType: "subject", targetId: subjectId },
    {
      precheck: async (tx) => {
        await requireAbac(tx, actor.accountId, subjectId, "export", {
          action: "export.requested",
          targetType: "subject",
          targetId: subjectId,
          traceId: actor.traceId,
        });
        const consent = await tx
          .selectFrom("consent_state")
          .select(["state", "expires_at"])
          .where("subject_id", "=", subjectId)
          .where("purpose", "=", "export")
          .executeTakeFirst();
        if (!exportConsentLive(consent, new Date())) throw new ServiceError("forbidden", "consent_required");
      },
      body: async (tx, requestId, validated) => {
        // Serialises concurrent requests for one subject, so the one-in-flight rule holds under a race.
        await sql`select pg_advisory_xact_lock(hashtextextended(${subjectId}::text, 0))`.execute(tx);
        const inFlight = await tx
          .selectFrom("exports")
          .select("id")
          .where("subject_id", "=", subjectId)
          .where("state", "in", ["REQUESTED", "BUILDING"])
          .where("created_at", ">", sql<Date>`now() - make_interval(mins => ${EXPORT_IN_FLIGHT_STALE_MINUTES})`)
          .executeTakeFirst();
        if (inFlight) throw new ServiceError("conflict", "export_in_progress");

        const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", subjectId).executeTakeFirstOrThrow();
        const row = await tx
          .insertInto("exports")
          .values({
            workspace_id: subject.workspace_id,
            subject_id: subjectId,
            requester_id: actor.accountId,
            scope_manifest: { scope: validated.scope },
            state: "REQUESTED",
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        return { export: exportViewFrom(row, new Date()), requestId, workspaceId: subject.workspace_id };
      },
    },
  );
}

/** One export as the requester sees it. The ABAC export decision is rechecked on every read. */
export async function getExport(actor: ServiceActor, subjectId: string, exportId: string): Promise<ExportView> {
  UuidSchema.parse(subjectId);
  UuidSchema.parse(exportId);
  return runRead(actor, async ({ tx }) => {
    await requireAbac(tx, actor.accountId, subjectId, "export", {
      action: "export.read",
      targetType: "export",
      targetId: exportId,
      traceId: actor.traceId,
    });
    const row = await tx
      .selectFrom("exports")
      .selectAll()
      .where("id", "=", exportId)
      .where("subject_id", "=", subjectId)
      .executeTakeFirst();
    if (!row) throw new ServiceError("not_found", "export_not_found");
    return exportViewFrom(row, new Date());
  });
}

/** Recent exports of one subject, newest first. */
export async function listExports(actor: ServiceActor, subjectId: string, limit = 20): Promise<ExportView[]> {
  UuidSchema.parse(subjectId);
  return runRead(actor, async ({ tx }) => {
    await requireAbac(tx, actor.accountId, subjectId, "export", {
      action: "export.read",
      targetType: "subject",
      targetId: subjectId,
      traceId: actor.traceId,
    });
    const rows = await tx
      .selectFrom("exports")
      .selectAll()
      .where("subject_id", "=", subjectId)
      .orderBy("created_at", "desc")
      .limit(Math.min(Math.max(limit, 1), 100))
      .execute();
    const now = new Date();
    return rows.map((row) => exportViewFrom(row, now));
  });
}

/**
 * A short-lived link to a READY archive. Authority and consent are rechecked at the moment of download, and the issue
 * is audited. The link lives EXPORT_DOWNLOAD_TTL_SECONDS (15 minutes).
 */
export async function issueExportDownload(
  actor: ServiceActor,
  subjectId: string,
  exportId: string,
): Promise<{ download: ExportDownload; requestId: string }> {
  const input = DownloadRequestSchema.parse({ subjectId, exportId });
  return runMutation(
    actor,
    input,
    DownloadRequestSchema,
    undefined,
    { route: "exports.download", auditAction: "export.download_link_issued", targetType: "export", targetId: exportId },
    {
      precheck: async (tx) => {
        await requireAbac(tx, actor.accountId, subjectId, "export", {
          action: "export.download_link_issued",
          targetType: "export",
          targetId: exportId,
          traceId: actor.traceId,
        });
      },
      body: async (tx, requestId) => {
        const row = await tx
          .selectFrom("exports")
          .selectAll()
          .where("id", "=", exportId)
          .where("subject_id", "=", subjectId)
          .executeTakeFirst();
        if (!row) throw new ServiceError("not_found", "export_not_found");
        const decision = decideExportDownload(row, new Date());
        if (!decision.allow) throw new ServiceError("conflict", decision.code);
        const signed = await presignAttachmentGet({
          key: row.object_key as string,
          bucket: row.bucket as string,
          filename: `posthumous-export-${exportId}.zip`,
          expiresInSeconds: EXPORT_DOWNLOAD_TTL_SECONDS,
        });
        return {
          download: {
            url: signed.url,
            expiresAt: new Date(Date.now() + EXPORT_DOWNLOAD_TTL_SECONDS * 1000).toISOString(),
            sha256: row.sha256 as string,
            byteSize: Number(row.byte_size),
          },
          requestId,
        };
      },
    },
  );
}
