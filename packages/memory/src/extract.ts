import { withJob, type JobScope, type Tx } from "@posthumous/db";
import { completeTask, stripSchema, type Reply, type Router } from "@posthumous/router";
import { planClaimEdges, type EdgeClaim } from "./edges";
import { prepareEvents, type PreparedEvent } from "./events";
import { MemoryError } from "./errors";
import { buildExtractionMessages, CLAIM_EXTRACTION_PROMPT_VERSION, extractionJobPattern, TEXT_PIPELINE_VERSION } from "./prompts";
import { isoDateOnly } from "./text";
import { ClaimCandidateSchema, ExtractionOutputSchema, type Authorship, type ExtractionRunResult } from "./types";
import { validateClaimCandidate, type PreparedClaim } from "./validate";

const REASONS = new Set([
  "schema_invalid",
  "quote_absent",
  "date_invalid",
  "precision_mismatch",
  "predicate_invalid",
  "instruction_ignored",
  "too_many_claims",
  "event_unlinked",
]);

type Span = { id: string; nativeText: string };

type Gate = {
  jobId: string;
  assetId: string;
  workspaceId: string;
  subjectId: string;
  epoch: number;
  authorship: Authorship;
  language: string;
  origin: string;
  audienceId: string | null;
  displayName: string;
  spans: Span[];
  replay?: ExtractionRunResult;
};

function note(bag: Record<string, number>, code: string): void {
  const reason = REASONS.has(code) ? code : "schema_invalid";
  bag[reason] = (bag[reason] ?? 0) + 1;
}

function readCounts(progress: unknown): Pick<ExtractionRunResult, "claims" | "rejected" | "rejectionReasons" | "latencyMs"> {
  if (!progress || typeof progress !== "object") return { claims: 0, rejected: 0, rejectionReasons: {}, latencyMs: [] };
  const row = progress as Record<string, unknown>;
  const rejectionReasons: Record<string, number> = {};
  if (row.reasons && typeof row.reasons === "object") {
    for (const [key, value] of Object.entries(row.reasons as Record<string, unknown>)) {
      if (typeof value === "number" && REASONS.has(key)) rejectionReasons[key] = value;
    }
  }
  const latencyMs = Array.isArray(row.latencyMs) ? row.latencyMs.filter((item): item is number => typeof item === "number") : [];
  return {
    claims: typeof row.claims === "number" ? row.claims : 0,
    rejected: typeof row.rejected === "number" ? row.rejected : 0,
    rejectionReasons,
    latencyMs,
  };
}

function metaString(metadata: unknown, key: string): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

let cachedSchema: Record<string, unknown> | undefined;

export function extractionSchema(): Record<string, unknown> {
  if (!cachedSchema) cachedSchema = stripSchema(ExtractionOutputSchema.toJSONSchema({ target: "draft-07" })) as Record<string, unknown>;
  return cachedSchema;
}

function normaliseModelClaim(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const row = value as Record<string, unknown>;
  const upper = (key: string) => (typeof row[key] === "string" ? row[key].trim().toUpperCase() : row[key]);
  let object = row.object;
  if (typeof object === "string") object = { type: "literal", value: object };
  const date = (key: string) => (row[key] === "" || row[key] == null ? null : row[key]);
  return {
    statement: row.statement,
    predicate: row.predicate,
    object,
    quote: row.quote,
    speaker: upper("speaker"),
    polarity: upper("polarity"),
    modality: upper("modality"),
    validFrom: date("validFrom"),
    validTo: date("validTo"),
    timePrecision: typeof row.timePrecision === "string" ? row.timePrecision.trim().toUpperCase() : "UNKNOWN",
    sensitivity: typeof row.sensitivity === "string" ? row.sensitivity.trim().toUpperCase() : "NORMAL",
    entities: Array.isArray(row.entities) ? row.entities : [],
  };
}

function objectValue(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const raw = (value as Record<string, unknown>).value;
  return typeof raw === "string" ? raw : "";
}

async function claimGate(tx: Tx, scope: JobScope, assetId: string): Promise<Gate> {
  const asset = await tx
    .selectFrom("assets")
    .select(["id", "workspace_id", "subject_id", "state", "audience_id"])
    .where("id", "=", assetId)
    .executeTakeFirst();
  if (!asset) throw new MemoryError("not_found", "asset_not_found");
  if (scope.subjectId && scope.subjectId !== asset.subject_id) throw new MemoryError("forbidden", "scope_mismatch");
  const version = await tx
    .selectFrom("asset_versions")
    .select(["id", "metadata_json"])
    .where("asset_id", "=", assetId)
    .orderBy("version", "desc")
    .executeTakeFirst();
  if (!version) throw new MemoryError("not_found", "asset_version_missing");
  const authorship = metaString(version.metadata_json, "authorship");
  if (authorship !== "SUBJECT" && authorship !== "CONTRIBUTOR") throw new MemoryError("invalid", "metadata");
  const job = await tx
    .selectFrom("workflow_jobs")
    .select(["id", "state", "progress", "updated_at", "attempts"])
    .where("idempotency_key", "like", extractionJobPattern(version.id))
    .orderBy("created_at", "desc")
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (!job) throw new MemoryError("not_found", "extraction_job_missing");
  if (job.state === "SUCCEEDED") {
    const counts = readCounts(job.progress);
    return {
      jobId: job.id,
      assetId,
      workspaceId: asset.workspace_id,
      subjectId: asset.subject_id,
      epoch: 0,
      authorship,
      language: metaString(version.metadata_json, "language") ?? "en",
      origin: metaString(version.metadata_json, "origin") ?? "TYPED",
      audienceId: asset.audience_id,
      displayName: "",
      spans: [],
      replay: { assetId, jobId: job.id, replayed: true, ...counts },
    };
  }
  if (job.state === "RUNNING") {
    const age = Date.now() - new Date(job.updated_at).getTime();
    if (age < 15 * 60 * 1000) throw new MemoryError("conflict", "extraction_in_progress");
  }
  const subject = await tx
    .selectFrom("subjects")
    .select(["policy_epoch", "display_name"])
    .where("id", "=", asset.subject_id)
    .executeTakeFirst();
  if (!subject) throw new MemoryError("not_found", "subject_not_found");
  const spans = await tx
    .selectFrom("segments")
    .select(["id", "native_text", "seq"])
    .where("asset_id", "=", assetId)
    .orderBy("seq", "asc")
    .execute();
  await tx
    .updateTable("workflow_jobs")
    .set({ state: "RUNNING", attempts: job.attempts + 1, error_code: null })
    .where("id", "=", job.id)
    .execute();
  return {
    jobId: job.id,
    assetId,
    workspaceId: asset.workspace_id,
    subjectId: asset.subject_id,
    epoch: Number(subject.policy_epoch),
    authorship,
    language: metaString(version.metadata_json, "language") ?? "en",
    origin: metaString(version.metadata_json, "origin") ?? "TYPED",
    audienceId: asset.audience_id,
    displayName: subject.display_name,
    spans: spans.filter((span) => span.native_text).map((span) => ({ id: span.id, nativeText: span.native_text ?? "" })),
  };
}

async function selfEntity(tx: Tx, gate: Gate): Promise<string> {
  await tx.selectFrom("subjects").select("id").where("id", "=", gate.subjectId).forUpdate().executeTakeFirst();
  const found = await tx
    .selectFrom("person_entities")
    .select("id")
    .where("subject_id", "=", gate.subjectId)
    .where("is_subject_self", "=", true)
    .executeTakeFirst();
  if (found) return found.id;
  const inserted = await tx
    .insertInto("person_entities")
    .values({
      workspace_id: gate.workspaceId,
      subject_id: gate.subjectId,
      label: gate.displayName,
      is_subject_self: true,
      verified_account_id: null,
      audience_id: null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return inserted.id;
}

async function openReview(tx: Tx, gate: Gate, targetType: string, targetId: string, reason: string, priority: number): Promise<void> {
  const open = await tx
    .selectFrom("review_items")
    .select("id")
    .where("target_type", "=", targetType)
    .where("target_id", "=", targetId)
    .where("state", "in", ["OPEN", "ASSIGNED"])
    .executeTakeFirst();
  if (open) return;
  await tx
    .insertInto("review_items")
    .values({
      workspace_id: gate.workspaceId,
      subject_id: gate.subjectId,
      target_type: targetType,
      target_id: targetId,
      reason,
      priority,
      assignee_id: null,
      decision: null,
      decision_note: null,
      reviewer_id: null,
      resolved_at: null,
    })
    .execute();
}

type Accepted = { segmentId: string; claim: PreparedClaim; model: string; provider: string };
type AcceptedEvent = { event: PreparedEvent<PreparedClaim> };

async function persistExtraction(
  tx: Tx,
  gate: Gate,
  accepted: Accepted[],
  acceptedEvents: AcceptedEvent[],
  reasons: Record<string, number>,
  latencyMs: number[],
): Promise<{ ok: true; result: ExtractionRunResult } | { ok: false; reason: "policy_epoch_changed" | "asset_state" }> {
  const subject = await tx.selectFrom("subjects").select(["policy_epoch"]).where("id", "=", gate.subjectId).executeTakeFirst();
  const asset = await tx.selectFrom("assets").select(["state"]).where("id", "=", gate.assetId).executeTakeFirst();
  if (!subject || Number(subject.policy_epoch) !== gate.epoch) {
    await tx.updateTable("workflow_jobs").set({ state: "POLICY_HOLD", error_code: "policy_epoch_changed" }).where("id", "=", gate.jobId).execute();
    return { ok: false, reason: "policy_epoch_changed" };
  }
  if (!asset || asset.state !== "PROCESSING") {
    await tx.updateTable("workflow_jobs").set({ state: "FAILED_PERMANENT", error_code: "asset_state" }).where("id", "=", gate.jobId).execute();
    return { ok: false, reason: "asset_state" };
  }

  const entityId = await selfEntity(tx, gate);
  const inserted: { id: string; claim: PreparedClaim }[] = [];
  for (const item of accepted) {
    const confidence = {
      model: item.model,
      provider: item.provider,
      promptVersion: CLAIM_EXTRACTION_PROMPT_VERSION,
      pipelineVersion: TEXT_PIPELINE_VERSION,
    };
    const row = await tx
      .insertInto("claims")
      .values({
        workspace_id: gate.workspaceId,
        subject_id: gate.subjectId,
        subject_entity_id: entityId,
        predicate: item.claim.predicate,
        object_json: { type: item.claim.object.type, value: item.claim.object.value },
        valid_from: item.claim.validFromDate,
        valid_to: item.claim.validToDate,
        event_time_precision: item.claim.timePrecision,
        assertion_kind: item.claim.assertionKind,
        polarity: item.claim.polarity,
        modality: item.claim.modality,
        confidence_json: confidence,
        sensitivity: item.claim.sensitivity,
        review_state: "PENDING",
        statement: item.claim.statement,
        supersedes_id: null,
        audience_id: gate.audienceId,
        extraction_model_run_id: null,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await tx
      .insertInto("claim_evidence")
      .values({
        workspace_id: gate.workspaceId,
        claim_id: row.id,
        segment_id: item.segmentId,
        role: "supports",
        quote: item.claim.quote,
        quote_char_start: item.claim.quoteCharStart,
        quote_char_end: item.claim.quoteCharEnd,
        reviewer_id: null,
      })
      .execute();
    inserted.push({ id: row.id, claim: item.claim });
  }

  const prior = await tx
    .selectFrom("claims")
    .select(["id", "statement", "predicate", "object_json", "polarity", "valid_from", "valid_to"])
    .where("subject_id", "=", gate.subjectId)
    .execute();
  const edgeClaims: EdgeClaim[] = prior.map((row) => ({
    key: row.id,
    statement: row.statement,
    predicate: row.predicate,
    objectValue: objectValue(row.object_json),
    polarity: row.polarity,
    validFrom: isoDateOnly(row.valid_from),
    validTo: isoDateOnly(row.valid_to),
  }));
  const newIds = new Set(inserted.map((item) => item.id));
  const flagged = new Set<string>();
  for (const edge of planClaimEdges(edgeClaims)) {
    if (!newIds.has(edge.claimKey) && !newIds.has(edge.otherKey)) continue;
    await tx
      .insertInto("claim_edges")
      .values({
        workspace_id: gate.workspaceId,
        claim_id: edge.claimKey,
        other_claim_id: edge.otherKey,
        type: edge.type,
        rationale: null,
      })
      .onConflict((oc) => oc.columns(["claim_id", "other_claim_id", "type"]).doNothing())
      .execute();
    if (edge.type === "CONTRADICTS") {
      flagged.add(edge.claimKey);
      flagged.add(edge.otherKey);
    }
  }

  // Events are PENDING and linked only to claims written in this run. Retrieval does not read events.
  const claimIdOf = new Map<PreparedClaim, string>(inserted.map((item) => [item.claim, item.id]));
  for (const { event } of acceptedEvents) {
    const row = await tx
      .insertInto("events")
      .values({
        workspace_id: gate.workspaceId,
        subject_id: gate.subjectId,
        event_type: event.eventType,
        title: event.title,
        date_from: event.dateFrom,
        date_to: event.dateTo,
        date_precision: event.datePrecision,
        place_entity_id: null,
        review_state: "PENDING",
        audience_id: gate.audienceId,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    for (const claim of event.claims) {
      const claimId = claimIdOf.get(claim);
      if (!claimId) throw new Error("event_claim_missing");
      await tx
        .insertInto("event_claims")
        .values({ workspace_id: gate.workspaceId, event_id: row.id, claim_id: claimId })
        .execute();
    }
    await openReview(tx, gate, "EVENT", row.id, "event_review", 3);
  }

  await openReview(tx, gate, "ASSET", gate.assetId, "story_review", 3);
  for (const item of inserted) {
    const highRisk = item.claim.sensitivity === "HIGH_RISK";
    const contradicts = flagged.has(item.id);
    if (!highRisk && !contradicts) continue;
    await openReview(tx, gate, "CLAIM", item.id, highRisk ? "HIGH_RISK" : "CONTRADICTS", highRisk ? 1 : 2);
  }

  const moved = await tx
    .updateTable("assets")
    .set({ state: "REVIEW_REQUIRED" })
    .where("id", "=", gate.assetId)
    .where("state", "=", "PROCESSING")
    .executeTakeFirst();
  if (Number(moved.numUpdatedRows) !== 1) throw new Error("asset_update_failed");

  const rejected = Object.values(reasons).reduce((sum, count) => sum + count, 0);
  const progress = { claims: inserted.length, rejected, reasons, latencyMs };
  await tx
    .updateTable("workflow_jobs")
    .set({ state: "SUCCEEDED", error_code: null, progress })
    .where("id", "=", gate.jobId)
    .execute();

  return {
    ok: true,
    result: {
      assetId: gate.assetId,
      jobId: gate.jobId,
      claims: inserted.length,
      rejected,
      rejectionReasons: reasons,
      latencyMs,
      replayed: false,
    },
  };
}

function readModelJson(reply: Reply): unknown {
  if (reply.json !== undefined) return reply.json;
  try {
    return JSON.parse(reply.text);
  } catch {
    return undefined;
  }
}

export type SpanInput = {
  text: string;
  authorship: Authorship;
  language: string;
  origin: string;
  subjectName: string;
};

export type SpanExtraction = {
  /** Aligned with the reply's `claims` array. `undefined` marks a claim that failed validation. */
  claims: (PreparedClaim | undefined)[];
  events: PreparedEvent<PreparedClaim>[];
  /** Reason codes only. Never source text. */
  reasons: string[];
  model: string;
  provider: string;
  elapsedMs: number;
};

/**
 * One model call over one bounded span, then code checks. A reply without `events` is still valid. Events may only
 * link to claims that passed validation; their dates come from those claims.
 */
export async function extractSpan(router: Router, span: SpanInput): Promise<SpanExtraction> {
  const reply = await completeTask(router, "claim_extraction", {
    messages: buildExtractionMessages({
      text: span.text,
      authorship: span.authorship,
      language: span.language,
      origin: span.origin,
      subjectName: span.subjectName,
    }),
    schema: extractionSchema(),
    schemaName: "claim_extraction",
    temperature: 0,
  });
  const out: SpanExtraction = { claims: [], events: [], reasons: [], model: reply.model, provider: reply.provider, elapsedMs: reply.elapsedMs };
  const parsed = readModelJson(reply);
  const rawClaims =
    parsed && typeof parsed === "object" && Array.isArray((parsed as { claims?: unknown }).claims)
      ? (parsed as { claims: unknown[] }).claims
      : null;
  if (!rawClaims) {
    out.reasons.push("schema_invalid");
    return out;
  }
  if (rawClaims.length > 40) out.reasons.push("too_many_claims");
  for (const item of rawClaims.slice(0, 40)) {
    const candidate = ClaimCandidateSchema.safeParse(normaliseModelClaim(item));
    if (!candidate.success) {
      out.reasons.push("schema_invalid");
      out.claims.push(undefined);
      continue;
    }
    const checked = validateClaimCandidate(candidate.data, span.text, span.authorship);
    if (!checked.ok) {
      out.reasons.push(...checked.reasons);
      out.claims.push(undefined);
      continue;
    }
    out.claims.push(checked.claim);
  }
  const proposals = (parsed as { events?: unknown }).events;
  if (Array.isArray(proposals)) {
    const prepared = prepareEvents(proposals.slice(0, 20), out.claims);
    out.events = prepared.events;
    out.reasons.push(...prepared.reasons);
  }
  return out;
}

/** Extract candidate claims and events for one asset. The model proposes. Code checks the quote, the dates and the links. */
export async function runClaimExtraction(jobScope: JobScope, assetId: string, deps: { router: Router }): Promise<ExtractionRunResult> {
  const gate = await withJob(jobScope, (tx) => claimGate(tx, jobScope, assetId));
  if (gate.replay) return gate.replay;

  const reasons: Record<string, number> = {};
  const latencyMs: number[] = [];
  const accepted: Accepted[] = [];
  const acceptedEvents: AcceptedEvent[] = [];
  try {
    for (const span of gate.spans) {
      const out = await extractSpan(deps.router, {
        text: span.nativeText,
        authorship: gate.authorship,
        language: gate.language,
        origin: gate.origin,
        subjectName: gate.displayName,
      });
      latencyMs.push(out.elapsedMs);
      for (const reason of out.reasons) note(reasons, reason);
      for (const claim of out.claims) {
        if (claim) accepted.push({ segmentId: span.id, claim, model: out.model, provider: out.provider });
      }
      for (const event of out.events) acceptedEvents.push({ event });
    }
  } catch (err) {
    const code = err instanceof Error ? err.name : "Error";
    await withJob(jobScope, (tx) =>
      tx.updateTable("workflow_jobs").set({ state: "FAILED_RETRYABLE", error_code: code.slice(0, 80) }).where("id", "=", gate.jobId).execute(),
    );
    throw err;
  }

  try {
    const outcome = await withJob(jobScope, (tx) => persistExtraction(tx, gate, accepted, acceptedEvents, reasons, latencyMs));
    if (!outcome.ok) throw new MemoryError("conflict", outcome.reason);
    return outcome.result;
  } catch (err) {
    if (err instanceof MemoryError && (err.message === "policy_epoch_changed" || err.message === "asset_state")) throw err;
    const code = err instanceof Error ? err.name : "Error";
    await withJob(jobScope, (tx) =>
      tx.updateTable("workflow_jobs").set({ state: "FAILED_RETRYABLE", error_code: code.slice(0, 80) }).where("id", "=", gate.jobId).execute(),
    ).catch(() => undefined);
    throw err;
  }
}
