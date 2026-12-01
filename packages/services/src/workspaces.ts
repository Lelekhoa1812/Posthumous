import {
  CreateWorkspaceRequestSchema,
  WorkspaceListResponseSchema,
  WorkspaceResponseSchema,
  type CreateWorkspaceRequest,
  type WorkspaceListResponse,
  type WorkspaceResponse,
} from "@posthumous/contracts";
import { sql } from "@posthumous/db";
import { runMutation, runRead } from "./execute.js";
import type { ServiceActor, ServiceOpts } from "./types.js";

export async function createWorkspace(
  actor: ServiceActor,
  input: CreateWorkspaceRequest,
  opts?: ServiceOpts,
): Promise<WorkspaceResponse> {
  return runMutation(actor, input, CreateWorkspaceRequestSchema, opts, {
    route: "workspaces.create",
    auditAction: "workspace.create",
    targetType: "workspace",
    skipSuccessAudit: true,
  }, {
    body: async (tx, requestId, validated) => {
      const r = await sql<{ id: string }>`select app.create_workspace(${validated.name}) as id`.execute(tx);
      const id = r.rows[0]?.id;
      if (!id) throw new Error("create_workspace_failed");
      const ws = await tx.selectFrom("workspaces").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
      return WorkspaceResponseSchema.parse({
        id: ws.id,
        name: ws.name,
        status: ws.status,
        region: ws.region,
        policyVersion: ws.policy_version,
        policyEpoch: Number(ws.policy_epoch),
        requestId,
      });
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      region: r.region,
      policyVersion: r.policyVersion,
      policyEpoch: r.policyEpoch,
      requestId: r.requestId,
    }),
  });
}

export async function listMyWorkspaces(actor: ServiceActor): Promise<WorkspaceListResponse> {
  return runRead(actor, async ({ requestId, tx }) => {
    const rows = await tx
      .selectFrom("workspaces")
      .innerJoin("memberships", "memberships.workspace_id", "workspaces.id")
      .select([
        "workspaces.id as id",
        "workspaces.name as name",
        "workspaces.status as status",
        "workspaces.policy_epoch as policy_epoch",
      ])
      .distinct()
      .where("memberships.account_id", "=", actor.accountId)
      .where("memberships.status", "=", "ACTIVE")
      .execute();
    return WorkspaceListResponseSchema.parse({
      items: rows.map((w) => ({
        id: w.id,
        name: w.name,
        status: w.status,
        policyEpoch: Number(w.policy_epoch),
      })),
      requestId,
    });
  });
}