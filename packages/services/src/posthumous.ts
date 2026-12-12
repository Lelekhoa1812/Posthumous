import {
  AttestDeathRequestSchema,
  OpenPosthumousRequestSchema,
  VOICE_TERMS_VERSION,
  type AttestDeathRequest,
  type OpenPosthumousRequest,
  type SubjectLifecycleState,
  type SubjectResponse,
} from "@posthumous/contracts";
import { isTransitionOk, transition } from "@posthumous/core";
import { sql } from "@posthumous/db";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation } from "./execute";
import { toSubjectResponse } from "./subjects";
import { activateTermsConsent } from "./terms";
import type { ServiceActor, ServiceOpts } from "./types";

/**
 * The workspace owner records that the person has died and never enrolled (ADR 0008). The database guard is the
 * authority: owner only, DRAFT only, once, and never while a subject seat is active.
 * No email-code step-up here or in `openPosthumousMemorial`: both run straight after the owner creates the memorial,
 * in the same signed-in flow (owner decision 2026-12-12). The audit row still records each action.
 */
export async function attestDeath(
  actor: ServiceActor,
  input: AttestDeathRequest,
  opts?: ServiceOpts,
): Promise<SubjectResponse> {
  return runMutation(actor, input, AttestDeathRequestSchema, opts, {
    route: "subjects.attest_death",
    auditAction: "subject.attest_death",
    targetType: "subject",
    targetId: input.subjectId,
  }, {
    precheck: async (tx) => {
      const subject = await tx
        .selectFrom("subjects")
        .select(["workspace_id", "lifecycle_state", "deceased_attested_at"])
        .where("id", "=", input.subjectId)
        .executeTakeFirst();
      if (!subject) throw new ServiceError("not_found", "subject_not_found");
      const owner = await tx
        .selectFrom("memberships")
        .select("id")
        .where("workspace_id", "=", subject.workspace_id)
        .where("account_id", "=", actor.accountId)
        .where("role", "=", "OWNER")
        .where("status", "=", "ACTIVE")
        .executeTakeFirst();
      if (!owner) throw new ServiceError("forbidden", "role_insufficient");
      if (subject.lifecycle_state !== "DRAFT") throw new ServiceError("conflict", "subject_not_draft");
    },
    body: async (tx, requestId, validated) => {
      const existing = await tx
        .selectFrom("subjects")
        .selectAll()
        .where("id", "=", validated.subjectId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (existing.deceased_attested_at != null) return toSubjectResponse(existing, requestId);
      const updated = await tx
        .updateTable("subjects")
        .set({ deceased_attested_at: sql<Date>`now()`, deceased_attested_by: actor.accountId })
        .where("id", "=", validated.subjectId)
        .returningAll()
        .executeTakeFirstOrThrow();
      await sql`select app.bump_policy_epoch(${validated.subjectId}::uuid, ${"subject.death_attested"})`.execute(tx);
      const fresh = await tx.selectFrom("subjects").selectAll().where("id", "=", updated.id).executeTakeFirstOrThrow();
      return toSubjectResponse(fresh, requestId);
    },
    idempotencyResponse: (r) => ({ id: r.id, lifecycleState: r.lifecycleState, policyEpoch: r.policyEpoch, requestId: r.requestId }),
  });
}

/**
 * Opens a memorial for a person who died without enrolling. The owner's terms confirmation is recorded as
 * posthumous and archive consent (and voice consent when asked) and the memorial goes live in the same transaction.
 */
export async function openPosthumousMemorial(
  actor: ServiceActor,
  input: OpenPosthumousRequest,
  opts?: ServiceOpts,
): Promise<SubjectResponse> {
  return runMutation(actor, input, OpenPosthumousRequestSchema, opts, {
    route: "subjects.open_posthumous",
    auditAction: "subject.open_posthumous",
    targetType: "subject",
    targetId: input.subjectId,
  }, {
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, input.subjectId, "manage_consent", {
        action: "subject.open_posthumous",
        targetType: "subject",
        targetId: input.subjectId,
        traceId: actor.traceId,
      });
    },
    body: async (tx, requestId, validated) => {
      const subject = await tx
        .selectFrom("subjects")
        .select(["workspace_id", "lifecycle_state", "frozen_from_state", "deceased_attested_at"])
        .where("id", "=", validated.subjectId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const next = transition("subject", subject.lifecycle_state, "open_posthumous", {
        deathAttested: subject.deceased_attested_at != null,
      });
      if (!isTransitionOk(next)) throw new ServiceError("conflict", next.reason);

      const base = {
        workspaceId: subject.workspace_id,
        subjectId: validated.subjectId,
        actorAccountId: actor.accountId,
        basis: "owner_for_deceased" as const,
      };
      await activateTermsConsent(tx, { ...base, purpose: "posthumous_text", termsVersion: validated.termsVersion });
      // The same confirmation covers keeping the stories and keepsakes the family adds: without archive consent the
      // stories page stays closed to the person who just opened the memorial (talk QA 2026-12-12).
      await activateTermsConsent(tx, { ...base, purpose: "archive", termsVersion: validated.termsVersion });
      if (validated.includeVoice) {
        await activateTermsConsent(tx, { ...base, purpose: "posthumous_voice", termsVersion: validated.termsVersion });
        await activateTermsConsent(tx, { ...base, purpose: "voice_replica", termsVersion: VOICE_TERMS_VERSION });
      }

      await requireAbac(tx, actor.accountId, validated.subjectId, "open_posthumous", {
        action: "subject.open_posthumous",
        targetType: "subject",
        targetId: validated.subjectId,
        traceId: actor.traceId,
      });

      const updated = await tx
        .updateTable("subjects")
        .set({ lifecycle_state: next.to as SubjectLifecycleState })
        .where("id", "=", validated.subjectId)
        .returningAll()
        .executeTakeFirstOrThrow();
      return toSubjectResponse(updated, requestId);
    },
    idempotencyResponse: (r) => ({ id: r.id, lifecycleState: r.lifecycleState, policyEpoch: r.policyEpoch, requestId: r.requestId }),
  });
}
