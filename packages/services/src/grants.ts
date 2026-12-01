import {
  CreateGrantRequestSchema,
  GrantListResponseSchema,
  GrantResponseSchema,
  ListGrantsRequestSchema,
  RevokeGrantRequestSchema,
  type CreateGrantRequest,
  type GrantListResponse,
  type GrantResponse,
  type ListGrantsRequest,
  type RevokeGrantRequest,
} from "@posthumous/contracts";
import { requireAbac } from "./abac-context.js";
import { runMutation, runRead } from "./execute.js";
import { assertStepUpFresh } from "./step-up.js";
import { ServiceError } from "./errors.js";
import type { ServiceActor, ServiceOpts } from "./types.js";

function toGrantResponse(
  row: {
    id: string;
    subject_id: string;
    grantee_account_id: string;
    action: string;
    audience_id: string | null;
    version: number;
    valid_from: Date;
    expires_at: Date | null;
    revoked_at: Date | null;
  },
  requestId: string,
): GrantResponse {
  return GrantResponseSchema.parse({
    id: row.id,
    subjectId: row.subject_id,
    granteeAccountId: row.grantee_account_id,
    action: row.action,
    audienceId: row.audience_id,
    version: row.version,
    validFrom: new Date(row.valid_from).toISOString(),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    requestId,
  });
}

export async function createGrant(
  actor: ServiceActor,
  input: CreateGrantRequest,
  opts?: ServiceOpts,
): Promise<GrantResponse> {
  const { withActor } = await import("@posthumous/db");
  const workspaceId = await withActor(actor, async (tx) => {
    const s = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", input.subjectId).executeTakeFirst();
    if (!s) throw new ServiceError("not_found", "subject_not_found");
    return s.workspace_id;
  });
  return runMutation(actor, input, CreateGrantRequestSchema, opts, {
    route: "grants.create",
    auditAction: "grant.create",
    targetType: "grant",
    targetId: null,
    workspaceId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, input.subjectId, "open_dispute", {
        action: "grant.create",
        targetType: "grant",
        targetId: null,
        traceId: actor.traceId,
      });
    },
    body: async (tx, requestId, validated) => {
      const subject = await tx.selectFrom("subjects").select(["workspace_id", "policy_epoch"]).where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      const inserted = await tx
        .insertInto("grants")
        .values({
          workspace_id: subject.workspace_id,
          subject_id: validated.subjectId,
          grantee_account_id: validated.granteeAccountId,
          action: validated.action,
          audience_id: validated.audienceId ?? null,
          expires_at: validated.expiresAt ? new Date(validated.expiresAt) : null,
          granted_by: actor.accountId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      const subjectAfter = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      const response = toGrantResponse(inserted, requestId);
      return Object.assign(response, { policyEpoch: Number(subjectAfter.policy_epoch) });
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      subjectId: r.subjectId,
      granteeAccountId: r.granteeAccountId,
      action: r.action,
      version: r.version,
      requestId: r.requestId,
    }),
    httpStatus: 201,
  });
}

export async function revokeGrant(
  actor: ServiceActor,
  input: RevokeGrantRequest,
  opts?: ServiceOpts,
): Promise<GrantResponse> {
  const { withActor } = await import("@posthumous/db");
  const workspaceId = await withActor(actor, async (tx) => {
    const s = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", input.subjectId).executeTakeFirst();
    if (!s) throw new ServiceError("not_found", "subject_not_found");
    return s.workspace_id;
  });
  return runMutation(actor, input, RevokeGrantRequestSchema, opts, {
    route: "grants.revoke",
    auditAction: "grant.revoke",
    targetType: "grant",
    targetId: input.grantId,
    workspaceId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    precheck: async (tx) => {
      const grant = await tx.selectFrom("grants").select(["subject_id"]).where("id", "=", input.grantId).executeTakeFirst();
      if (!grant) throw new ServiceError("not_found", "grant_not_found");
      if (grant.subject_id !== input.subjectId) throw new ServiceError("not_found", "grant_not_found");
      await requireAbac(tx, actor.accountId, input.subjectId, "open_dispute", {
        action: "grant.revoke",
        targetType: "grant",
        targetId: input.grantId,
        traceId: actor.traceId,
      });
    },
    body: async (tx, requestId) => {
      const updated = await tx
        .updateTable("grants")
        .set({ revoked_at: new Date() })
        .where("id", "=", input.grantId)
        .where("subject_id", "=", input.subjectId)
        .returningAll()
        .executeTakeFirst();
      if (!updated) throw new ServiceError("not_found", "grant_not_found");
      const subjectAfter = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", input.subjectId).executeTakeFirstOrThrow();
      const response = toGrantResponse(updated, requestId);
      return Object.assign(response, { policyEpoch: Number(subjectAfter.policy_epoch) });
    },
    idempotencyResponse: (r) => ({ id: r.id, subjectId: r.subjectId, revokedAt: r.revokedAt, requestId: r.requestId }),
  });
}

export async function listGrants(actor: ServiceActor, input: ListGrantsRequest): Promise<GrantListResponse> {
  const validated = ListGrantsRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const rows = await tx
      .selectFrom("grants")
      .selectAll()
      .where("subject_id", "=", validated.subjectId)
      .orderBy("created_at", "desc")
      .limit(validated.limit ?? 50)
      .execute();
    const items = rows.map((row) =>
      GrantResponseSchema.omit({ requestId: true }).parse({
        id: row.id,
        subjectId: row.subject_id,
        granteeAccountId: row.grantee_account_id,
        action: row.action,
        audienceId: row.audience_id,
        version: row.version,
        validFrom: new Date(row.valid_from).toISOString(),
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
      }),
    );
    return GrantListResponseSchema.parse({ items, requestId });
  });
}