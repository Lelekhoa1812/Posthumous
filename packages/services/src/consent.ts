import {
  ConsentResponseSchema,
  ConsentStateResponseSchema,
  GetSubjectRequestSchema,
  RecordConsentEventRequestSchema,
  type ConsentResponse,
  type ConsentStateResponse,
  type GetSubjectRequest,
  type RecordConsentEventRequest,
} from "@posthumous/contracts";
import { requireAbac } from "./abac-context";
import { runMutation, runRead } from "./execute";
import type { ServiceActor, ServiceOpts } from "./types";

export async function recordConsentEvent(
  actor: ServiceActor,
  input: RecordConsentEventRequest,
  opts?: ServiceOpts,
): Promise<ConsentResponse> {
  return runMutation(actor, input, RecordConsentEventRequestSchema, opts, {
    route: "consent.record",
    auditAction: "consent.event",
    targetType: "subject",
    targetId: input.subjectId,
  }, {
    resolveWorkspaceId: async (tx, v) => {
      const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", v.subjectId).executeTakeFirst();
      return subject?.workspace_id ?? null;
    },
    precheck: async (tx) => {
      const action = input.decision === "REVOKED" ? "revoke_consent" : "manage_consent";
      await requireAbac(tx, actor.accountId, input.subjectId, action, {
        action: "consent.event",
        targetType: "subject",
        targetId: input.subjectId,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
    },
    body: async (tx, requestId, validated, audit) => {
      const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      audit.setWorkspaceId(subject.workspace_id);
      const inserted = await tx
        .insertInto("consent_events")
        .values({
          workspace_id: subject.workspace_id,
          subject_id: validated.subjectId,
          version: validated.version,
          purpose: validated.purpose,
          decision: validated.decision,
          scope_json: JSON.parse(JSON.stringify(validated.scope ?? {})),
          policy_version: validated.policyVersion,
          actor_account_id: actor.accountId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      return ConsentResponseSchema.parse({
        id: inserted.id,
        subjectId: inserted.subject_id,
        purpose: inserted.purpose,
        decision: inserted.decision,
        version: inserted.version,
        requestId,
      });
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      subjectId: r.subjectId,
      purpose: r.purpose,
      decision: r.decision,
      version: r.version,
      requestId: r.requestId,
    }),
    httpStatus: 201,
  });
}

export async function getConsentState(actor: ServiceActor, input: GetSubjectRequest): Promise<ConsentStateResponse> {
  const validated = GetSubjectRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const rows = await tx
      .selectFrom("consent_state")
      .select(["purpose", "state", "version"])
      .where("subject_id", "=", validated.subjectId)
      .execute();
    return ConsentStateResponseSchema.parse({
      subjectId: validated.subjectId,
      items: rows.map((r) => ({ purpose: r.purpose, state: r.state, version: r.version })),
      requestId,
    });
  });
}