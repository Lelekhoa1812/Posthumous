import {
  CloseReportRequestSchema,
  FileReportRequestSchema,
  ListMemorialJobsRequestSchema,
  ListReportsRequestSchema,
  type CloseReportRequest,
  type FileReportRequest,
  type JobMetadata,
  type ListMemorialJobsRequest,
  type ListReportsRequest,
} from "@posthumous/contracts";
import { sql } from "@posthumous/db";
import { buildAbacBundle, requireAbac } from "./abac-context";
import { runMutation, runRead } from "./execute";
import { ServiceError } from "./errors";
import type { ServiceActor, ServiceOpts } from "./types";

/** At most this many OPEN reports per account in any rolling 24 hours (all memorials together). */
export const REPORT_OPEN_CAP_PER_DAY = 10;

/** Throws `rate_limited` once the reporter has reached the open-report cap. Pure so the rule is testable. */
export function assertReportCapacity(openInLastDay: number): void {
  if (openInLastDay >= REPORT_OPEN_CAP_PER_DAY) throw new ServiceError("rate_limited", "report_cap_reached");
}

export type ReportResponse = {
  id: string;
  subjectId: string;
  category: string;
  state: string;
  createdAt: string;
  requestId: string;
};

export type ReportListItem = {
  id: string;
  subjectId: string;
  category: string;
  state: string;
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export type CloseReportResponse = {
  id: string;
  subjectId: string;
  state: string;
  resolvedAt: string;
  requestId: string;
};

const iso = (v: Date | string): string => new Date(v).toISOString();

/**
 * Keeps only the metadata columns a steward may see. Payloads, progress, idempotency keys and workflow
 * run ids never leave the database through this path.
 */
export function toJobMetadata(
  row: {
    id: string;
    type: string;
    state: string;
    attempts: number;
    created_at: Date | string;
    updated_at: Date | string;
    error_code: string | null;
  } & Record<string, unknown>,
): JobMetadata {
  return {
    id: row.id,
    type: row.type,
    state: row.state,
    attempts: Number(row.attempts),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    errorCode: row.error_code,
  };
}

/**
 * Any active member of the memorial may file, viewers included. The membership check reads the existing
 * ABAC bundle (memberships filtered to this subject), so there is no parallel role table.
 * The note is never written to the audit trail or logs.
 */
export async function fileReport(actor: ServiceActor, input: FileReportRequest, opts?: ServiceOpts): Promise<ReportResponse> {
  return runMutation(actor, input, FileReportRequestSchema, opts, {
    route: "reports.file",
    auditAction: "report.file",
    targetType: "subject",
    targetId: input.subjectId,
  }, {
    resolveWorkspaceId: async (tx, v) => {
      const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", v.subjectId).executeTakeFirst();
      return subject?.workspace_id ?? null;
    },
    precheck: async (tx, audit) => {
      const bundle = await buildAbacBundle(tx, actor.accountId, input.subjectId);
      if (!bundle) throw new ServiceError("not_found", "subject_not_found");
      audit.setWorkspaceId(bundle.resource.workspaceId);
      if (bundle.actor.roles.length === 0) throw new ServiceError("forbidden", "role_insufficient");
    },
    body: async (tx, requestId, validated, audit) => {
      const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      audit.setWorkspaceId(subject.workspace_id);
      // One report at a time per account, so parallel requests cannot all pass the count before any insert.
      await sql`select pg_advisory_xact_lock(hashtextextended(${"report-cap:" + actor.accountId}, 0))`.execute(tx);
      const recent = await sql<{ n: number }>`
        select count(*)::int as n from misuse_reports
        where reporter_id = ${actor.accountId}::uuid and state = 'OPEN' and created_at > now() - interval '1 day'
      `.execute(tx);
      assertReportCapacity(Number(recent.rows[0]?.n ?? 0));
      const row = await tx
        .insertInto("misuse_reports")
        .values({
          workspace_id: subject.workspace_id,
          subject_id: validated.subjectId,
          reporter_id: actor.accountId,
          category: validated.category,
          note: validated.note ?? null,
          state: "OPEN",
        })
        .returning(["id", "subject_id", "category", "state", "created_at"])
        .executeTakeFirstOrThrow();
      return {
        id: row.id,
        subjectId: row.subject_id ?? validated.subjectId,
        category: row.category,
        state: row.state,
        createdAt: iso(row.created_at),
        requestId,
      };
    },
    idempotencyResponse: (r) => ({ id: r.id, subjectId: r.subjectId, category: r.category, state: r.state, createdAt: r.createdAt, requestId: r.requestId }),
    httpStatus: 201,
  });
}

/** Stewards (owner, subject, executor, trust operator) list a memorial's reports. Operators need MFA via ABAC. */
export async function listReports(actor: ServiceActor, input: ListReportsRequest): Promise<ReportListItem[]> {
  const v = ListReportsRequestSchema.parse(input);
  return runRead(actor, async ({ tx }) => {
    await requireAbac(tx, actor.accountId, v.subjectId, "read_case", {
      action: "reports.list",
      targetType: "subject",
      targetId: v.subjectId,
      traceId: actor.traceId,
    });
    let query = tx
      .selectFrom("misuse_reports")
      .select(["id", "subject_id", "category", "state", "note", "created_at", "resolved_at"])
      .where("subject_id", "=", v.subjectId);
    if (v.state) query = query.where("state", "=", v.state);
    const rows = await query.orderBy("created_at", "desc").limit(v.limit).execute();
    return rows.map((r) => ({
      id: r.id,
      subjectId: r.subject_id ?? v.subjectId,
      category: r.category,
      state: r.state,
      note: r.note,
      createdAt: iso(r.created_at),
      resolvedAt: r.resolved_at ? iso(r.resolved_at) : null,
    }));
  });
}

/** Closes a report. Closing an already closed report is a conflict, so the audit trail stays one line per decision. */
export async function closeReport(actor: ServiceActor, input: CloseReportRequest, opts?: ServiceOpts): Promise<CloseReportResponse> {
  return runMutation(actor, input, CloseReportRequestSchema, opts, {
    route: "reports.close",
    auditAction: "report.close",
    targetType: "report",
    targetId: input.reportId,
  }, {
    resolveWorkspaceId: async (tx, v) => {
      const row = await tx.selectFrom("misuse_reports").select("workspace_id").where("id", "=", v.reportId).executeTakeFirst();
      return row?.workspace_id ?? null;
    },
    precheck: async (tx, audit) => {
      const row = await tx.selectFrom("misuse_reports").select(["subject_id", "workspace_id", "state"]).where("id", "=", input.reportId).executeTakeFirst();
      if (!row || !row.subject_id) throw new ServiceError("not_found", "report_not_found");
      audit.setWorkspaceId(row.workspace_id);
      await requireAbac(tx, actor.accountId, row.subject_id, "read_case", {
        action: "report.close",
        targetType: "report",
        targetId: input.reportId,
        traceId: actor.traceId,
      });
      if (row.state === "RESOLVED") throw new ServiceError("conflict", "report_already_closed");
    },
    body: async (tx, requestId, validated) => {
      const updated = await tx
        .updateTable("misuse_reports")
        .set({ state: "RESOLVED", resolved_at: sql<Date>`now()`, resolved_by: actor.accountId })
        .where("id", "=", validated.reportId)
        .where("state", "<>", "RESOLVED")
        .returning(["id", "subject_id", "state", "resolved_at"])
        .executeTakeFirst();
      if (!updated || !updated.resolved_at || !updated.subject_id) throw new ServiceError("conflict", "report_already_closed");
      return {
        id: updated.id,
        subjectId: updated.subject_id,
        state: updated.state,
        resolvedAt: iso(updated.resolved_at),
        requestId,
      };
    },
    idempotencyResponse: (r) => ({ id: r.id, subjectId: r.subjectId, state: r.state, resolvedAt: r.resolvedAt, requestId: r.requestId }),
  });
}

/** Background job metadata for one memorial. Same steward gate as reports; contributors and viewers are refused. */
export async function listMemorialJobs(actor: ServiceActor, input: ListMemorialJobsRequest): Promise<JobMetadata[]> {
  const v = ListMemorialJobsRequestSchema.parse(input);
  return runRead(actor, async ({ tx }) => {
    await requireAbac(tx, actor.accountId, v.subjectId, "read_case", {
      action: "jobs.list",
      targetType: "subject",
      targetId: v.subjectId,
      traceId: actor.traceId,
    });
    const rows = await tx
      .selectFrom("workflow_jobs")
      .select(["id", "type", "state", "attempts", "created_at", "updated_at", "error_code"])
      .where("subject_id", "=", v.subjectId)
      .orderBy("updated_at", "desc")
      .limit(v.limit)
      .execute();
    return rows.map(toJobMetadata);
  });
}
