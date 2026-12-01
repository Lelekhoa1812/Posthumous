import type { Tx } from "@posthumous/db";
import {
  MemoryError,
  StoryDecisionSchema,
  StoryInputSchema,
  addStory as storeStory,
  decideStory as applyStoryDecision,
  listReview as readStoryReview,
  publishSnapshot as releaseSnapshot,
  restrictClaim as applyRestrictClaim,
  RestrictClaimSchema,
  type RestrictClaimInput,
  type StoryDecision,
  type StoryInput,
} from "@posthumous/memory";
import { z } from "zod";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import type { ServiceActor, ServiceOpts } from "./types";

const PublishInputSchema = z.strictObject({ snapshotId: z.uuid() });

const STORY_ROLES = new Set(["OWNER", "SUBJECT", "EXECUTOR", "CONTRIBUTOR"]);
const REVIEW_ROLES = new Set(["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER"]);
const PUBLISH_ROLES = new Set(["OWNER", "EXECUTOR"]);

function asService(err: unknown): never {
  if (err instanceof MemoryError) {
    const code = err.code === "not_found" || err.code === "forbidden" || err.code === "conflict" ? err.code : "invalid";
    throw new ServiceError(code, err.message);
  }
  throw err;
}

async function rolesFor(tx: Tx, accountId: string, subjectId: string): Promise<Set<string>> {
  const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", subjectId).executeTakeFirst();
  if (!subject) throw new ServiceError("not_found", "subject_not_found");
  const rows = await tx
    .selectFrom("memberships")
    .select(["role", "subject_id"])
    .where("account_id", "=", accountId)
    .where("workspace_id", "=", subject.workspace_id)
    .where("status", "=", "ACTIVE")
    .execute();
  return new Set(rows.filter((row) => row.subject_id === null || row.subject_id === subjectId).map((row) => row.role));
}

async function allowAbac(err: unknown, roles: Set<string>, permitted: Set<string>): Promise<void> {
  if (!(err instanceof ServiceError)) throw err;
  const soft = err.message === "role_insufficient" || err.message === "not_assigned" || err.message === "invalid_subject_state";
  if (soft && [...roles].some((role) => permitted.has(role))) return;
  throw err;
}

export async function addStory(actor: ServiceActor, input: StoryInput, opts?: ServiceOpts) {
  return runMutation(actor, input, StoryInputSchema, opts, {
    route: "memory.addStory",
    auditAction: "story.add",
    targetType: "asset",
    workspaceId: input.workspaceId,
    skipSuccessAudit: true,
  }, {
    precheck: async (tx) => {
      const roles = await rolesFor(tx, actor.accountId, input.subjectId);
      if (![...roles].some((role) => STORY_ROLES.has(role))) throw new ServiceError("forbidden", "role_insufficient");
      try {
        await requireAbac(tx, actor.accountId, input.subjectId, "contribute", {
          action: "story.add",
          targetType: "subject",
          targetId: input.subjectId,
          traceId: actor.traceId,
        }, { assigned: true });
      } catch (err) {
        await allowAbac(err, roles, STORY_ROLES);
      }
    },
    body: async (tx, requestId, validated) => {
      try {
        const result = await storeStory(actor.accountId, validated, { tx, traceId: actor.traceId ?? null });
        return { ...result, requestId, id: result.assetId, workspaceId: validated.workspaceId };
      } catch (err) {
        asService(err);
      }
    },
  });
}

export async function listReview(actor: ServiceActor, subjectId: string) {
  return runRead(actor, async ({ requestId, tx }) => {
    const roles = await rolesFor(tx, actor.accountId, subjectId);
    if (![...roles].some((role) => REVIEW_ROLES.has(role))) throw new ServiceError("forbidden", "role_insufficient");
    try {
      await requireAbac(tx, actor.accountId, subjectId, "review_evidence", {
        action: "story.review_list",
        targetType: "subject",
        targetId: subjectId,
        traceId: actor.traceId,
      }, { assigned: true });
    } catch (err) {
      await allowAbac(err, roles, REVIEW_ROLES);
    }
    try {
      const review = await readStoryReview(actor.accountId, subjectId, { tx, traceId: actor.traceId ?? null });
      return { ...review, requestId };
    } catch (err) {
      asService(err);
    }
  });
}

export async function decideStory(actor: ServiceActor, input: StoryDecision, opts?: ServiceOpts) {
  return runMutation(actor, input, StoryDecisionSchema, opts, {
    route: "memory.decideStory",
    auditAction: "story.review",
    targetType: "asset",
    workspaceId: input.workspaceId,
    targetId: input.assetId,
    skipSuccessAudit: true,
  }, {
    precheck: async (tx) => {
      const roles = await rolesFor(tx, actor.accountId, input.subjectId);
      if (![...roles].some((role) => REVIEW_ROLES.has(role))) throw new ServiceError("forbidden", "role_insufficient");
      try {
        await requireAbac(tx, actor.accountId, input.subjectId, "review_evidence", {
          action: "story.review",
          targetType: "asset",
          targetId: input.assetId,
          traceId: actor.traceId,
        }, { assigned: true });
      } catch (err) {
        await allowAbac(err, roles, REVIEW_ROLES);
      }
    },
    body: async (tx, requestId, validated) => {
      try {
        const result = await applyStoryDecision(actor.accountId, validated, { tx, traceId: actor.traceId ?? null });
        return { ...result, requestId, id: result.assetId, workspaceId: validated.workspaceId };
      } catch (err) {
        asService(err);
      }
    },
  });
}

export async function restrictClaim(actor: ServiceActor, input: RestrictClaimInput, opts?: ServiceOpts) {
  return runMutation(actor, input, RestrictClaimSchema, opts, {
    route: "memory.restrictClaim",
    auditAction: "claim.restrict",
    targetType: "claim",
    workspaceId: input.workspaceId,
    targetId: input.claimId,
    skipSuccessAudit: true,
  }, {
    precheck: async (tx) => {
      const roles = await rolesFor(tx, actor.accountId, input.subjectId);
      if (![...roles].some((role) => REVIEW_ROLES.has(role))) throw new ServiceError("forbidden", "role_insufficient");
      try {
        await requireAbac(tx, actor.accountId, input.subjectId, "review_evidence", {
          action: "claim.restrict",
          targetType: "claim",
          targetId: input.claimId,
          traceId: actor.traceId,
        }, { assigned: true });
      } catch (err) {
        await allowAbac(err, roles, REVIEW_ROLES);
      }
    },
    body: async (tx, requestId, validated) => {
      try {
        const result = await applyRestrictClaim(actor.accountId, validated, { tx, traceId: actor.traceId ?? null });
        return { ...result, requestId, id: result.claimId, workspaceId: validated.workspaceId };
      } catch (err) {
        asService(err);
      }
    },
  });
}

export async function publishSnapshot(actor: ServiceActor, snapshotId: string, opts?: ServiceOpts) {
  return runMutation(actor, { snapshotId }, PublishInputSchema, opts, {
    route: "memory.publishSnapshot",
    auditAction: "snapshot.publish",
    targetType: "snapshot",
    targetId: snapshotId,
    skipSuccessAudit: true,
  }, {
    precheck: async (tx) => {
      const snapshot = await tx.selectFrom("snapshots").select(["subject_id"]).where("id", "=", snapshotId).executeTakeFirst();
      if (!snapshot) throw new ServiceError("not_found", "snapshot_not_found");
      const roles = await rolesFor(tx, actor.accountId, snapshot.subject_id);
      if (![...roles].some((role) => PUBLISH_ROLES.has(role))) throw new ServiceError("forbidden", "role_insufficient");
      await requireAbac(tx, actor.accountId, snapshot.subject_id, "read_case", {
        action: "snapshot.publish",
        targetType: "snapshot",
        targetId: snapshotId,
        traceId: actor.traceId,
      });
    },
    body: async (tx, requestId) => {
      try {
        const result = await releaseSnapshot(actor.accountId, snapshotId, { tx, traceId: actor.traceId ?? null });
        const row = await tx.selectFrom("snapshots").select(["workspace_id"]).where("id", "=", snapshotId).executeTakeFirstOrThrow();
        return { ...result, requestId, id: result.snapshotId, workspaceId: row.workspace_id };
      } catch (err) {
        asService(err);
      }
    },
  });
}
