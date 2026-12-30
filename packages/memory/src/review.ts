import { sql, type Tx } from "@posthumous/db";
import { readObjectBytes } from "@posthumous/storage";
import type { z } from "zod";
import { auditOk } from "./audit";
import { inCall, type MemoryCall } from "./call";
import { MemoryError } from "./errors";
import { tombstoneUnitsForClaims } from "./tombstone";
import { isoDateOnly } from "./text";
import {
  RestrictClaimSchema,
  StoryDecisionSchema,
  STORY_MAX_CHARS,
  type RestrictClaimInput,
  type RestrictClaimResult,
  type ReviewClaimFlag,
  type ReviewEventView,
  type ReviewList,
  type ReviewStory,
  type StoryDecision,
  type StoryDecisionResult,
} from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REVIEW_ROLES = new Set(["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER"]);

type ParsedDecision = z.output<typeof StoryDecisionSchema>;

function metaString(metadata: unknown, key: string): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

async function hasRole(tx: Tx, accountId: string, workspaceId: string, subjectId: string, roles: Set<string>): Promise<boolean> {
  const rows = await tx
    .selectFrom("memberships")
    .select(["role", "subject_id"])
    .where("account_id", "=", accountId)
    .where("workspace_id", "=", workspaceId)
    .where("status", "=", "ACTIVE")
    .execute();
  return rows.some((row) => roles.has(row.role) && (row.subject_id === null || row.subject_id === subjectId));
}

async function bumpEpoch(tx: Tx, subjectId: string, reason: string): Promise<number> {
  const bumped = await sql<{ bump_policy_epoch: number }>`
    select app.bump_policy_epoch(${subjectId}::uuid, ${reason}) as bump_policy_epoch
  `.execute(tx);
  return Number(bumped.rows[0]?.bump_policy_epoch ?? 0);
}

async function readReview(tx: Tx, actorId: string, subjectId: string): Promise<ReviewList> {
  if (!UUID_RE.test(subjectId)) throw new MemoryError("invalid", "subject_id");
  const subject = await tx.selectFrom("subjects").select(["id", "workspace_id"]).where("id", "=", subjectId).executeTakeFirst();
  if (!subject) throw new MemoryError("not_found", "subject_not_found");
  if (!(await hasRole(tx, actorId, subject.workspace_id, subjectId, REVIEW_ROLES))) throw new MemoryError("forbidden", "role_insufficient");
  const assets = await tx
    .selectFrom("assets")
    .select(["id", "state", "original_blob_id", "created_at"])
    .where("subject_id", "=", subjectId)
    .where("state", "in", ["PROCESSING", "REVIEW_REQUIRED", "APPROVED", "REJECTED"])
    // Stories only. An uploaded file has no version row and is reviewed on the files screen.
    .where((eb) =>
      eb.exists(eb.selectFrom("asset_versions").select("asset_versions.id").whereRef("asset_versions.asset_id", "=", "assets.id")),
    )
    .orderBy("created_at", "asc")
    .execute();
  const stories: ReviewStory[] = [];
  for (const asset of assets) {
    const version = await tx
      .selectFrom("asset_versions")
      .select(["metadata_json"])
      .where("asset_id", "=", asset.id)
      .orderBy("version", "desc")
      .executeTakeFirst();
    const segments = await tx
      .selectFrom("segments")
      .select(["id", "seq", "kind", "char_start", "char_end", "native_text", "speaker_label", "review_state", "authored_by_subject", "attribution_state"])
      .where("asset_id", "=", asset.id)
      .orderBy("seq", "asc")
      .execute();
    const evidence = segments.length
      ? await tx
          .selectFrom("claim_evidence")
          .innerJoin("claims", "claims.id", "claim_evidence.claim_id")
          .select([
            "claims.id as claim_id",
            "claims.statement",
            "claims.predicate",
            "claims.polarity",
            "claims.modality",
            "claims.sensitivity",
            "claims.assertion_kind",
            "claims.review_state",
            "claim_evidence.quote",
            "claim_evidence.quote_char_start",
            "claim_evidence.quote_char_end",
            "claim_evidence.segment_id",
          ])
          .where("claim_evidence.role", "=", "supports")
          .where(
            "claim_evidence.segment_id",
            "in",
            segments.map((segment) => segment.id),
          )
          .execute()
      : [];
    const claimIds = [...new Set(evidence.map((row) => row.claim_id))];
    const edges = claimIds.length
      ? await tx
          .selectFrom("claim_edges")
          .select(["claim_id", "other_claim_id", "type"])
          .where((eb) => eb.or([eb("claim_id", "in", claimIds), eb("other_claim_id", "in", claimIds)]))
          .execute()
      : [];
    const flagsFor = (claimId: string, sensitivity: string): ReviewClaimFlag[] => {
      const flags: ReviewClaimFlag[] = [];
      if (sensitivity === "HIGH_RISK") flags.push("HIGH_RISK");
      if (edges.some((edge) => edge.type === "CONTRADICTS" && (edge.claim_id === claimId || edge.other_claim_id === claimId))) flags.push("CONTRADICTS");
      if (edges.some((edge) => edge.type === "DUPLICATE_OF" && (edge.claim_id === claimId || edge.other_claim_id === claimId))) flags.push("DUPLICATE");
      return flags;
    };
    let text = segments.map((segment) => segment.native_text ?? "").join("\n\n");
    if (asset.original_blob_id) {
      const blob = await tx.selectFrom("blobs").select(["bucket", "object_key"]).where("id", "=", asset.original_blob_id).executeTakeFirst();
      if (blob) {
        try {
          const bytes = await readObjectBytes({ key: blob.object_key, bucket: blob.bucket, maxBytes: STORY_MAX_CHARS * 4 });
          text = Buffer.from(bytes).toString("utf8");
        } catch {
          // The segments still show the story when the object store is unreachable.
        }
      }
    }
    const seen = new Set<string>();
    const eventRows = segments.length
      ? await tx
          .selectFrom("events")
          .innerJoin("event_claims", "event_claims.event_id", "events.id")
          .innerJoin("claim_evidence", "claim_evidence.claim_id", "event_claims.claim_id")
          .innerJoin("segments", "segments.id", "claim_evidence.segment_id")
          .select(["events.id", "events.title", "events.event_type", "events.date_from", "events.date_to", "events.date_precision", "events.review_state"])
          .where("segments.asset_id", "=", asset.id)
          .execute()
      : [];
    const eventById = new Map<string, (typeof eventRows)[number]>();
    for (const row of eventRows) eventById.set(row.id, row);
    const eventIds = [...eventById.keys()];
    const eventLinks = eventIds.length
      ? await tx.selectFrom("event_claims").select(["event_id", "claim_id"]).where("event_id", "in", eventIds).execute()
      : [];
    const events: ReviewEventView[] = [...eventById.values()].map((row) => ({
      eventId: row.id,
      title: row.title,
      eventType: row.event_type,
      dateFrom: isoDateOnly(row.date_from),
      dateTo: isoDateOnly(row.date_to),
      datePrecision: row.date_precision,
      reviewState: row.review_state,
      claimIds: eventLinks.filter((link) => link.event_id === row.id).map((link) => link.claim_id),
    }));
    stories.push({
      assetId: asset.id,
      state: asset.state,
      title: metaString(version?.metadata_json, "title"),
      authorship: metaString(version?.metadata_json, "authorship"),
      authorRelation: metaString(version?.metadata_json, "authorRelation"),
      language: metaString(version?.metadata_json, "language"),
      origin: metaString(version?.metadata_json, "origin"),
      text,
      segments: segments.map((segment) => ({
        segmentId: segment.id,
        seq: segment.seq,
        kind: segment.kind,
        charStart: segment.char_start,
        charEnd: segment.char_end,
        nativeText: segment.native_text ?? "",
        speakerLabel: segment.speaker_label,
        reviewState: segment.review_state,
        authoredBySubject: segment.authored_by_subject,
        attributionState: segment.attribution_state,
      })),
      claims: evidence.flatMap((row) => {
        if (seen.has(row.claim_id)) return [];
        seen.add(row.claim_id);
        return [{
          claimId: row.claim_id,
          statement: row.statement,
          predicate: row.predicate,
          polarity: row.polarity,
          modality: row.modality,
          sensitivity: row.sensitivity,
          assertionKind: row.assertion_kind,
          reviewState: row.review_state,
          quote: row.quote,
          quoteCharStart: row.quote_char_start,
          quoteCharEnd: row.quote_char_end,
          segmentId: row.segment_id,
          flags: flagsFor(row.claim_id, row.sensitivity),
        }];
      }),
      events,
    });
  }
  return { subjectId, stories };
}

function reviewStateFor(decision: "APPROVE" | "REJECT" | "RESTRICT"): "APPROVED" | "REJECTED" | "RESTRICTED" {
  if (decision === "APPROVE") return "APPROVED";
  if (decision === "RESTRICT") return "RESTRICTED";
  return "REJECTED";
}

/**
 * Every PENDING event of the story needs exactly one decision, as the claims do. When the story text is rejected,
 * every event must be rejected too. Pure check, so the rule is unit-tested without a database.
 */
export function checkEventDecisions(
  pendingEventIds: readonly string[],
  decisions: readonly { eventId: string; decision: "APPROVE" | "REJECT" | "RESTRICT" }[],
  approveText: boolean,
): void {
  const seen = new Set<string>();
  for (const item of decisions) {
    if (seen.has(item.eventId)) throw new MemoryError("invalid", "event_decision_duplicate");
    seen.add(item.eventId);
  }
  const pending = new Set(pendingEventIds);
  if ([...seen].some((id) => !pending.has(id))) throw new MemoryError("invalid", "event_decision_invalid");
  if (pendingEventIds.some((id) => !seen.has(id))) throw new MemoryError("invalid", "event_decision_missing");
  if (!approveText && decisions.some((item) => item.decision !== "REJECT")) throw new MemoryError("invalid", "text_rejected");
}

type EventChoice = "APPROVE" | "REJECT" | "RESTRICT";

/** The reviewer's choice for an event, capped by what was decided for the claims it cites. */
export function effectiveEventDecision(choice: EventChoice, linked: readonly EventChoice[]): EventChoice {
  if (choice === "RESTRICT" || linked.includes("RESTRICT")) return "RESTRICT";
  return linked.includes("REJECT") ? "REJECT" : choice;
}

async function writeDecision(tx: Tx, actorId: string, traceId: string | null, input: StoryDecision): Promise<StoryDecisionResult> {
  let decision: ParsedDecision;
  try {
    decision = StoryDecisionSchema.parse(input);
  } catch {
    throw new MemoryError("invalid", "validation_failed");
  }
  const asset = await tx
    .selectFrom("assets")
    .select(["id", "workspace_id", "subject_id", "state"])
    .where("id", "=", decision.assetId)
    .forUpdate()
    .executeTakeFirst();
  if (!asset) throw new MemoryError("not_found", "asset_not_found");
  if (asset.workspace_id !== decision.workspaceId || asset.subject_id !== decision.subjectId) throw new MemoryError("invalid", "scope_mismatch");
  if (!(await hasRole(tx, actorId, asset.workspace_id, asset.subject_id, REVIEW_ROLES))) throw new MemoryError("forbidden", "role_insufficient");
  const version = await tx
    .selectFrom("asset_versions")
    .select(["metadata_json"])
    .where("asset_id", "=", asset.id)
    .orderBy("version", "desc")
    .executeTakeFirst();
  if (!version) throw new MemoryError("not_found", "story_not_found");
  if (asset.state !== "REVIEW_REQUIRED") {
    throw new MemoryError("conflict", asset.state === "PROCESSING" ? "extraction_pending" : "already_decided");
  }
  const authorship = metaString(version?.metadata_json, "authorship");
  if (authorship !== "SUBJECT" && authorship !== "CONTRIBUTOR") throw new MemoryError("invalid", "metadata");

  const pending = await tx
    .selectFrom("claims")
    .innerJoin("claim_evidence", "claim_evidence.claim_id", "claims.id")
    .innerJoin("segments", "segments.id", "claim_evidence.segment_id")
    .select(["claims.id"])
    .where("segments.asset_id", "=", asset.id)
    .where("claims.review_state", "=", "PENDING")
    .execute();
  const pendingIds = [...new Set(pending.map((row) => row.id))];
  const decided = new Set<string>();
  for (const item of decision.claims) {
    if (decided.has(item.claimId)) throw new MemoryError("invalid", "claim_decision_duplicate");
    decided.add(item.claimId);
  }
  if (pendingIds.some((id) => !decided.has(id)) || [...decided].some((id) => !pendingIds.includes(id))) {
    throw new MemoryError("invalid", "claim_decision_missing");
  }
  if (!decision.approveText && decision.claims.some((item) => item.decision !== "REJECT")) {
    throw new MemoryError("invalid", "text_rejected");
  }
  const pendingEvents = await tx
    .selectFrom("events")
    .innerJoin("event_claims", "event_claims.event_id", "events.id")
    .innerJoin("claim_evidence", "claim_evidence.claim_id", "event_claims.claim_id")
    .innerJoin("segments", "segments.id", "claim_evidence.segment_id")
    .select(["events.id"])
    .where("segments.asset_id", "=", asset.id)
    .where("events.review_state", "=", "PENDING")
    .execute();
  checkEventDecisions(
    [...new Set(pendingEvents.map((row) => row.id))],
    decision.events,
    decision.approveText,
  );

  await tx
    .updateTable("segments")
    .set({
      review_state: decision.approveText ? "APPROVED" : "REJECTED",
      attribution_state: decision.approveText ? (authorship === "SUBJECT" ? "CONFIRMED" : "THIRD_PARTY") : "PROPOSED",
      authored_by_subject: decision.approveText && authorship === "SUBJECT",
    })
    .where("asset_id", "=", asset.id)
    .execute();

  const claimIds: string[] = [];
  const tombstoneIds: string[] = [];
  const hiddenIds: string[] = [];
  for (const item of decision.claims) {
    const state = reviewStateFor(item.decision);
    if (item.correctedStatement && item.decision !== "REJECT") {
      const old = await tx.selectFrom("claims").selectAll().where("id", "=", item.claimId).executeTakeFirst();
      if (!old) throw new MemoryError("not_found", "claim_not_found");
      const created = await tx
        .insertInto("claims")
        .values({
          workspace_id: old.workspace_id,
          subject_id: old.subject_id,
          subject_entity_id: old.subject_entity_id,
          predicate: old.predicate,
          object_json: old.object_json,
          valid_from: old.valid_from,
          valid_to: old.valid_to,
          event_time_precision: old.event_time_precision,
          assertion_kind: old.assertion_kind,
          polarity: old.polarity,
          modality: old.modality,
          confidence_json: old.confidence_json,
          sensitivity: old.sensitivity,
          review_state: state,
          statement: item.correctedStatement,
          version: old.version + 1,
          supersedes_id: old.id,
          audience_id: old.audience_id,
          extraction_model_run_id: old.extraction_model_run_id,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const evidence = await tx.selectFrom("claim_evidence").selectAll().where("claim_id", "=", old.id).execute();
      for (const row of evidence) {
        await tx
          .insertInto("claim_evidence")
          .values({
            workspace_id: row.workspace_id,
            claim_id: created.id,
            segment_id: row.segment_id,
            role: row.role,
            quote: row.quote,
            quote_char_start: row.quote_char_start,
            quote_char_end: row.quote_char_end,
            reviewer_id: actorId,
          })
          .execute();
      }
      await tx.updateTable("claims").set({ review_state: "REJECTED" }).where("id", "=", old.id).execute();
      // An event that cited the old wording now cites the corrected claim too.
      const links = await tx.selectFrom("event_claims").select(["event_id"]).where("claim_id", "=", old.id).execute();
      for (const link of links) {
        await tx.insertInto("event_claims").values({ workspace_id: asset.workspace_id, event_id: link.event_id, claim_id: created.id }).execute();
      }
      claimIds.push(created.id);
      tombstoneIds.push(old.id);
      if (state === "RESTRICTED") hiddenIds.push(created.id);
    } else {
      await tx.updateTable("claims").set({ review_state: state }).where("id", "=", item.claimId).execute();
      claimIds.push(item.claimId);
      if (state === "REJECTED") tombstoneIds.push(item.claimId);
      if (state === "RESTRICTED") hiddenIds.push(item.claimId);
    }
    const itemDecision = item.correctedStatement && item.decision !== "REJECT" ? "CORRECT" : item.decision;
    await tx
      .updateTable("review_items")
      .set({
        state: "RESOLVED",
        decision: itemDecision,
        decision_note: decision.note ?? null,
        reviewer_id: actorId,
        resolved_at: new Date(),
      })
      .where("target_type", "=", "CLAIM")
      .where("target_id", "=", item.claimId)
      .where("state", "in", ["OPEN", "ASSIGNED"])
      .execute();
  }

  const claimChoice = new Map(decision.claims.map((claim) => [claim.claimId, claim.decision]));
  for (const item of decision.events) {
    const links = await tx.selectFrom("event_claims").select(["claim_id"]).where("event_id", "=", item.eventId).execute();
    const linked = links.flatMap((link) => {
      const choice = claimChoice.get(link.claim_id);
      return choice ? [choice] : [];
    });
    const choice = effectiveEventDecision(item.decision, linked);
    await tx.updateTable("events").set({ review_state: reviewStateFor(choice) }).where("id", "=", item.eventId).execute();
    await tx
      .updateTable("review_items")
      .set({
        state: "RESOLVED",
        decision: choice,
        decision_note: decision.note ?? null,
        reviewer_id: actorId,
        resolved_at: new Date(),
      })
      .where("target_type", "=", "EVENT")
      .where("target_id", "=", item.eventId)
      .where("state", "in", ["OPEN", "ASSIGNED"])
      .execute();
  }

  await tx
    .updateTable("review_items")
    .set({
      state: "RESOLVED",
      decision: decision.approveText ? "APPROVE" : "REJECT",
      decision_note: decision.note ?? null,
      reviewer_id: actorId,
      resolved_at: new Date(),
    })
    .where("target_type", "=", "ASSET")
    .where("target_id", "=", asset.id)
    .where("state", "in", ["OPEN", "ASSIGNED"])
    .execute();

  const assetState = decision.approveText ? "APPROVED" : "REJECTED";
  await tx.updateTable("assets").set({ state: assetState }).where("id", "=", asset.id).execute();
  const scope = { workspaceId: asset.workspace_id, subjectId: asset.subject_id };
  await tombstoneUnitsForClaims(tx, scope, tombstoneIds, "story.review", false);
  await tombstoneUnitsForClaims(tx, scope, hiddenIds, "story.review", true);
  const policyEpoch = await bumpEpoch(tx, asset.subject_id, "story.review");
  await auditOk(tx, {
    workspaceId: asset.workspace_id,
    actorId: actorId,
    action: "story.review",
    targetType: "asset",
    targetId: asset.id,
    policyEpoch,
    traceId,
  });
  return { assetId: asset.id, state: assetState, policyEpoch, claimIds };
}

export async function listReview(actorAccountId: string, subjectId: string, call?: MemoryCall): Promise<ReviewList> {
  return inCall(actorAccountId, call, (tx) => readReview(tx, actorAccountId, subjectId));
}

/** One transaction: the story, its claims and the open review items move together. Nothing is approved by a model. */
export async function decideStory(actorAccountId: string, decision: StoryDecision, call?: MemoryCall): Promise<StoryDecisionResult> {
  return inCall(actorAccountId, call, (tx) => writeDecision(tx, actorAccountId, call?.traceId ?? null, decision));
}

async function writeRestrict(tx: Tx, actorId: string, traceId: string | null, input: RestrictClaimInput): Promise<RestrictClaimResult> {
  let parsed: RestrictClaimInput;
  try {
    parsed = RestrictClaimSchema.parse(input);
  } catch {
    throw new MemoryError("invalid", "validation_failed");
  }
  const claim = await tx
    .selectFrom("claims")
    .select(["id", "workspace_id", "subject_id", "review_state"])
    .where("id", "=", parsed.claimId)
    .forUpdate()
    .executeTakeFirst();
  if (!claim) throw new MemoryError("not_found", "claim_not_found");
  if (claim.workspace_id !== parsed.workspaceId || claim.subject_id !== parsed.subjectId) throw new MemoryError("invalid", "scope_mismatch");
  if (!(await hasRole(tx, actorId, claim.workspace_id, claim.subject_id, REVIEW_ROLES))) throw new MemoryError("forbidden", "role_insufficient");
  if (claim.review_state !== "APPROVED") throw new MemoryError("conflict", "claim_not_approved");
  await tx.updateTable("claims").set({ review_state: "RESTRICTED" }).where("id", "=", claim.id).execute();
  // An event that cites the claim is hidden with it.
  await tx
    .updateTable("events")
    .set({ review_state: "RESTRICTED" })
    .where("id", "in", tx.selectFrom("event_claims").select("event_id").where("claim_id", "=", claim.id))
    .execute();
  await tx
    .updateTable("review_items")
    .set({
      state: "RESOLVED",
      decision: "RESTRICT",
      decision_note: parsed.note ?? null,
      reviewer_id: actorId,
      resolved_at: new Date(),
    })
    .where("target_type", "=", "CLAIM")
    .where("target_id", "=", claim.id)
    .where("state", "in", ["OPEN", "ASSIGNED"])
    .execute();
  const tombstoned = await tombstoneUnitsForClaims(tx, { workspaceId: claim.workspace_id, subjectId: claim.subject_id }, [claim.id], "claim.restrict", true);
  const policyEpoch = await bumpEpoch(tx, claim.subject_id, "claim.restrict");
  await auditOk(tx, {
    workspaceId: claim.workspace_id,
    actorId,
    action: "claim.restrict",
    targetType: "claim",
    targetId: claim.id,
    policyEpoch,
    traceId,
  });
  return { claimId: claim.id, reviewState: "RESTRICTED", tombstoned, policyEpoch };
}

/** Steward only. Hides an approved claim and tombstones answer units that cite it, then bumps the epoch. */
export async function restrictClaim(actorAccountId: string, input: RestrictClaimInput, call?: MemoryCall): Promise<RestrictClaimResult> {
  return inCall(actorAccountId, call, (tx) => writeRestrict(tx, actorAccountId, call?.traceId ?? null, input));
}
