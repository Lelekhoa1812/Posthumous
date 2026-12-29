import { hasContextHeaderColumns, sql, type Tx } from "@posthumous/db";
import { originalObjectKey, putObjectBytes, sha256Hex, uuidv7 } from "@posthumous/storage";
import type { z } from "zod";
import { auditOk } from "./audit";
import { inCall, type MemoryCall } from "./call";
import { MemoryError } from "./errors";
import { extractionJobKey, extractionJobPattern, segmentParamsHash, TEXT_PIPELINE_VERSION } from "./prompts";
import { languageSpansFor } from "./idiolect/spans";
import { segmentText } from "./segment";
import { assertStoryText, nfcForSearch } from "./text";
import { StoryInputSchema, type AddStoryResult, type StoryInput } from "./types";

type ParsedStory = z.output<typeof StoryInputSchema>;

async function loadStory(tx: Tx, assetId: string, replayed: boolean): Promise<AddStoryResult> {
  const asset = await tx
    .selectFrom("assets")
    .select(["id", "original_blob_id", "content_sha256"])
    .where("id", "=", assetId)
    .executeTakeFirst();
  if (!asset?.original_blob_id || !asset.content_sha256) throw new MemoryError("not_found", "story_not_found");
  const version = await tx
    .selectFrom("asset_versions")
    .select(["id"])
    .where("asset_id", "=", assetId)
    .orderBy("version", "desc")
    .executeTakeFirst();
  const derivative = await tx
    .selectFrom("derivatives")
    .select(["id"])
    .where("asset_id", "=", assetId)
    .where("kind", "=", "TEXT_EXTRACT")
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  const segments = await tx.selectFrom("segments").select(["id"]).where("asset_id", "=", assetId).orderBy("seq", "asc").execute();
  if (!version || !derivative) throw new MemoryError("not_found", "story_not_found");
  const job = await tx
    .selectFrom("workflow_jobs")
    .select(["id"])
    .where("idempotency_key", "like", extractionJobPattern(version.id))
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!job) throw new MemoryError("not_found", "story_job_missing");
  return {
    assetId,
    assetVersionId: version.id,
    blobId: asset.original_blob_id,
    derivativeId: derivative.id,
    segmentIds: segments.map((segment) => segment.id),
    jobId: job.id,
    contentSha256: asset.content_sha256,
    replayed,
  };
}

async function writeStory(tx: Tx, actorId: string, traceId: string | null, input: StoryInput): Promise<AddStoryResult> {
  let validated: ParsedStory;
  try {
    validated = StoryInputSchema.parse(input);
  } catch {
    throw new MemoryError("invalid", "validation_failed");
  }
  const bytes = assertStoryText(validated.text);
  const sha = sha256Hex(bytes);
  const subject = await tx
    .selectFrom("subjects")
    .select(["id", "workspace_id", "policy_epoch"])
    .where("id", "=", validated.subjectId)
    .executeTakeFirst();
  if (!subject) throw new MemoryError("not_found", "subject_not_found");
  if (subject.workspace_id !== validated.workspaceId) throw new MemoryError("invalid", "scope_mismatch");
  if (validated.audienceId) {
    const audience = await tx
      .selectFrom("audiences")
      .select("id")
      .where("id", "=", validated.audienceId)
      .where("subject_id", "=", validated.subjectId)
      .executeTakeFirst();
    if (!audience) throw new MemoryError("invalid", "audience_not_found");
  }

  await sql`select pg_advisory_xact_lock(hashtextextended(${`${validated.subjectId}:${sha}`}, 0))`.execute(tx);
  const existing = await tx
    .selectFrom("assets")
    .select(["id"])
    .where("subject_id", "=", validated.subjectId)
    .where("content_sha256", "=", sha)
    .where("state", "not in", ["DELETED", "DELETION_PENDING"])
    .orderBy("created_at", "asc")
    .executeTakeFirst();
  if (existing) return loadStory(tx, existing.id, true);

  const drafts = segmentText(validated.text, {
    mode: "prose",
    kind: validated.origin === "GUIDED_CAPTURE" ? "CAPTURE_ANSWER" : "PARAGRAPH",
  });
  if (drafts.length === 0) throw new MemoryError("invalid", "text_empty");

  const blobId = uuidv7();
  const key = originalObjectKey(validated.workspaceId, blobId);
  const stored = await putObjectBytes({ key, bytes, contentType: "text/plain; charset=utf-8" });
  const blob = await tx
    .insertInto("blobs")
    .values({
      id: blobId,
      workspace_id: validated.workspaceId,
      bucket: stored.bucket,
      object_key: stored.key,
      version_id: null,
      sha256: sha,
      size_bytes: stored.bytes,
      mime: "text/plain; charset=utf-8",
      sniffed_mime: "text/plain",
      kms_key_ref: null,
      state: "AVAILABLE",
      deletion_due_at: null,
      // Set before RETURNING: the blob must pass the SELECT policy for its uploader (migration 0049, review R7).
      uploader_account_id: actorId,
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  const asset = await tx
    .insertInto("assets")
    .values({
      workspace_id: validated.workspaceId,
      subject_id: validated.subjectId,
      uploader_id: actorId,
      kind: validated.origin === "GUIDED_CAPTURE" ? "CAPTURE_RESPONSE" : "TEXT",
      original_blob_id: blob.id,
      source_origin: validated.origin === "GUIDED_CAPTURE" ? "GUIDED_CAPTURE" : "UPLOAD",
      original_filename: null,
      rights_assertion: validated.rightsAssertion,
      source_date_text: validated.sourceDateText ?? null,
      source_date_from: validated.sourceDateFrom ?? null,
      source_date_to: validated.sourceDateTo ?? null,
      audience_id: validated.audienceId,
      state: "PROCESSING",
      failure_code: null,
      content_sha256: sha,
      parent_asset_id: null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  const metadata = {
    title: validated.title ?? null,
    authorship: validated.authorship,
    authorRelation: validated.authorRelation ?? null,
    language: validated.language,
    origin: validated.origin,
    sourceDatePrecision: validated.sourceDatePrecision,
    sourceDateText: validated.sourceDateText ?? null,
  };
  const version = await tx
    .insertInto("asset_versions")
    .values({
      workspace_id: validated.workspaceId,
      asset_id: asset.id,
      version: 1,
      metadata_json: metadata,
      processing_status: "SEGMENTED",
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  const paramsHash = segmentParamsHash();
  const derivative = await tx
    .insertInto("derivatives")
    .values({
      workspace_id: validated.workspaceId,
      subject_id: validated.subjectId,
      asset_id: asset.id,
      parent_derivative_id: null,
      blob_id: null,
      kind: "TEXT_EXTRACT",
      pipeline_version: TEXT_PIPELINE_VERSION,
      model_run_id: null,
      params_sha256: paramsHash,
      quality_json: { segments: drafts.length },
      status: "COMPLETE",
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  const hasHeader = await hasContextHeaderColumns(tx);
  const segmentIds: string[] = [];
  const headerForDraft = (charStart: number, charEnd: number): string | null => {
    if (validated.segmentContextHeaders && validated.segmentContextHeaders.length > 0) {
      let best: { overlap: number; header: string } | null = null;
      for (const span of validated.segmentContextHeaders) {
        const overlap = Math.min(charEnd, span.charEnd) - Math.max(charStart, span.charStart);
        if (overlap > 0 && (!best || overlap > best.overlap)) best = { overlap, header: span.header };
      }
      if (best) return best.header;
    }
    return validated.contextHeader ?? null;
  };
  for (const draft of drafts) {
    const contextHeader = hasHeader ? headerForDraft(draft.charStart, draft.charEnd) : null;
    const row = await tx
      .insertInto("segments")
      .values({
        workspace_id: validated.workspaceId,
        subject_id: validated.subjectId,
        derivative_id: derivative.id,
        asset_id: asset.id,
        kind: draft.kind,
        seq: draft.seq,
        start_ms: draft.startMs ?? null,
        end_ms: draft.endMs ?? null,
        page: null,
        bbox: null,
        char_start: draft.charStart,
        char_end: draft.charEnd,
        native_text: draft.nativeText,
        normalized_text: nfcForSearch(draft.nativeText),
        ...(contextHeader ? { context_header: contextHeader } : {}),
        language_spans: sql`${JSON.stringify(languageSpansFor(validated.language, draft.nativeText.length))}::jsonb`,
        speaker_cluster_id: null,
        speaker_label: draft.speakerLabel ?? null,
        attributed_person_id: null,
        attribution_state: "PROPOSED",
        authored_by_subject: false,
        quality_json: {},
        audience_id: validated.audienceId,
        review_state: "PENDING",
        supersedes_id: null,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    segmentIds.push(row.id);
  }

  const job = await tx
    .insertInto("workflow_jobs")
    .values({
      workspace_id: validated.workspaceId,
      subject_id: validated.subjectId,
      type: "extract_claims",
      idempotency_key: extractionJobKey(version.id),
      workflow_run_id: null,
      state: "PENDING",
      progress: { stage: "extract_claims" },
      error_code: null,
      policy_epoch: Number(subject.policy_epoch),
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  await auditOk(tx, {
    workspaceId: validated.workspaceId,
    actorId: actorId,
    action: "story.add",
    targetType: "asset",
    targetId: asset.id,
    policyEpoch: Number(subject.policy_epoch),
    traceId,
  });

  return {
    assetId: asset.id,
    assetVersionId: version.id,
    blobId: blob.id,
    derivativeId: derivative.id,
    segmentIds,
    jobId: job.id,
    contentSha256: sha,
    replayed: false,
  };
}

/** Store one typed story as an immutable original, then queue claim extraction. Same bytes and subject return the same asset. */
export async function addStory(actorAccountId: string, input: StoryInput, call?: MemoryCall): Promise<AddStoryResult> {
  return inCall(actorAccountId, call, (tx) => writeStory(tx, actorAccountId, call?.traceId ?? null, input));
}
