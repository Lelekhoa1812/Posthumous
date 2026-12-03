/**
 * The export build job's database and storage steps (F08, BUILD_STATE B08). The durable workflow in
 * apps/web/workflows/build-export.ts calls these inside its steps. Every database access runs under withJob and is
 * scoped to the export's workspace and subject. Storage reads and writes happen outside any transaction.
 *
 * State path: REQUESTED -> BUILDING -> READY | FAILED. Each transition is conditional on the prior state, so a
 * retried step cannot move an export twice.
 */
import { EXPORT_MAX_BYTES, EXPORT_RETENTION_DAYS, ExportScopeSchema, type ExportCounts, type ExportFailureCode } from "@posthumous/contracts";
import { sql, withJob, type Tx } from "@posthumous/db";
import { putObjectBytes, readObjectBytes, subjectExportObjectKey } from "@posthumous/storage";
import { createHash } from "node:crypto";
import {
  ExportBuildError,
  assembleSubjectArchive,
  planSubjectExport,
  writeZip,
  type ExportSourceRows,
  type ExportPlan,
  type SourceAsset,
  type SourceClaim,
  type SourceConsentEvent,
  type SourceHeirAttestation,
  type SourceSegment,
} from "./export-archive";
import { exportConsentLive } from "./exports";

export type ExportJobInput = { workspaceId: string; subjectId: string; exportId: string };

export type ExportBuildOutcome = { status: "READY"; byteSize: number; sha256: string; counts: ExportCounts } | { status: "FAILED"; failureCode: ExportFailureCode };

/** Lifecycle states in which an archive is not built: the subject is under dispute, deletion or deleted. */
const CLOSED_LIFECYCLE = new Set(["FROZEN", "DELETION_PENDING", "DELETED"]);

/** Moves REQUESTED to BUILDING. Returns false when the export is already past that point (a repeated step). */
export async function claimExportForBuild(input: ExportJobInput): Promise<boolean> {
  const result = await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, (tx) =>
    tx
      .updateTable("exports")
      .set({ state: "BUILDING" })
      .where("id", "=", input.exportId)
      .where("workspace_id", "=", input.workspaceId)
      .where("subject_id", "=", input.subjectId)
      .where("state", "=", "REQUESTED")
      .executeTakeFirst(),
  );
  return Number(result.numUpdatedRows) === 1;
}

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Reads everything the archive may hold for one subject. Each query filters on the subject, and the worker policy
 * adds the job's workspace and subject. Rows come back as plain values, not as the database's row objects.
 */
export async function collectSubjectRows(tx: Tx, input: ExportJobInput): Promise<{
  rows: ExportSourceRows;
  scopeJson: unknown;
  lifecycle: string;
  consentLive: boolean;
}> {
  const subject = await tx
    .selectFrom("subjects")
    .select(["id", "display_name", "lifecycle_state"])
    .where("id", "=", input.subjectId)
    .where("workspace_id", "=", input.workspaceId)
    .executeTakeFirstOrThrow();

  const exportRow = await tx
    .selectFrom("exports")
    .select(["scope_manifest"])
    .where("id", "=", input.exportId)
    .where("subject_id", "=", input.subjectId)
    .executeTakeFirstOrThrow();

  const consent = await tx
    .selectFrom("consent_state")
    .select(["state", "expires_at"])
    .where("subject_id", "=", input.subjectId)
    .where("purpose", "=", "export")
    .executeTakeFirst();

  const assetRows = await tx
    .selectFrom("assets as a")
    .leftJoin("blobs as b", (join) => join.onRef("b.id", "=", "a.original_blob_id").onRef("b.workspace_id", "=", "a.workspace_id"))
    .select([
      "a.id as id",
      "a.subject_id as subject_id",
      "a.kind as kind",
      "a.state as state",
      "a.rights_state as rights_state",
      "a.original_filename as original_filename",
      "a.created_at as created_at",
      "b.sha256 as blob_sha256",
      "b.size_bytes as blob_size",
      "b.bucket as blob_bucket",
      "b.object_key as blob_object_key",
      "b.state as blob_state",
      "b.mime as blob_mime",
    ])
    .where("a.subject_id", "=", input.subjectId)
    .where("a.workspace_id", "=", input.workspaceId)
    .execute();

  const segmentRows = await tx
    .selectFrom("segments")
    .select(["id", "subject_id", "asset_id", "seq", "kind", "start_ms", "end_ms", "page", "native_text", "normalized_text", "speaker_label", "attribution_state", "review_state"])
    .where("subject_id", "=", input.subjectId)
    .where("workspace_id", "=", input.workspaceId)
    .execute();

  const claimRows = await tx
    .selectFrom("claims")
    .select(["id", "subject_id", "statement", "predicate", "assertion_kind", "event_time_precision", "valid_from", "valid_to", "version", "review_state", "created_at"])
    .where("subject_id", "=", input.subjectId)
    .where("workspace_id", "=", input.workspaceId)
    .where("review_state", "=", "APPROVED")
    .execute();
  const claimIds = claimRows.map((c) => c.id);
  const evidenceRows = claimIds.length
    ? await tx
        .selectFrom("claim_evidence")
        .select(["claim_id", "segment_id", "role", "quote"])
        .where("workspace_id", "=", input.workspaceId)
        .where("claim_id", "in", claimIds)
        .execute()
    : [];

  const consentRows = await tx
    .selectFrom("consent_events")
    .select(["id", "subject_id", "purpose", "decision", "version", "policy_version", "signed_at", "created_at"])
    .where("subject_id", "=", input.subjectId)
    .where("workspace_id", "=", input.workspaceId)
    .where("purpose", "in", ["voice_replica", "posthumous_voice"])
    .execute();

  const heirRows = await tx
    .selectFrom("voice_heir_attestations")
    .select(["id", "subject_id", "relationship", "statement_version", "attested_at", "revoked_at", "revoke_reason"])
    .where("subject_id", "=", input.subjectId)
    .where("workspace_id", "=", input.workspaceId)
    .execute();

  const evidenceByClaim = new Map<string, Array<{ segmentId: string; role: string; quote: string | null }>>();
  for (const e of evidenceRows) {
    const list = evidenceByClaim.get(e.claim_id) ?? [];
    list.push({ segmentId: e.segment_id, role: e.role, quote: e.quote });
    evidenceByClaim.set(e.claim_id, list);
  }

  const assets: SourceAsset[] = assetRows.map((a) => ({
    subjectId: a.subject_id,
    id: a.id,
    kind: a.kind,
    state: a.state,
    rightsState: a.rights_state,
    originalFilename: a.original_filename,
    createdAt: iso(a.created_at) as string,
    blob:
      a.blob_object_key && a.blob_bucket
        ? {
            sha256: a.blob_sha256,
            sizeBytes: a.blob_size === null ? null : Number(a.blob_size),
            bucket: a.blob_bucket,
            objectKey: a.blob_object_key,
            state: a.blob_state ?? "PENDING",
            mime: a.blob_mime,
          }
        : null,
  }));

  const segments: SourceSegment[] = segmentRows.map((s) => ({
    subjectId: s.subject_id,
    id: s.id,
    assetId: s.asset_id,
    seq: s.seq,
    kind: s.kind,
    startMs: s.start_ms,
    endMs: s.end_ms,
    page: s.page,
    text: s.normalized_text ?? s.native_text ?? "",
    speakerLabel: s.speaker_label,
    attributionState: s.attribution_state,
    reviewState: s.review_state,
  }));

  const claims: SourceClaim[] = claimRows.map((c) => ({
    subjectId: c.subject_id,
    id: c.id,
    statement: c.statement,
    predicate: c.predicate,
    assertionKind: c.assertion_kind,
    eventTimePrecision: c.event_time_precision,
    validFrom: c.valid_from === null ? null : String(c.valid_from),
    validTo: c.valid_to === null ? null : String(c.valid_to),
    version: c.version,
    reviewState: c.review_state,
    createdAt: iso(c.created_at) as string,
    evidence: evidenceByClaim.get(c.id) ?? [],
  }));

  const consentEvents: SourceConsentEvent[] = consentRows.map((e) => ({
    subjectId: e.subject_id,
    id: e.id,
    purpose: e.purpose,
    decision: e.decision,
    version: e.version,
    policyVersion: e.policy_version,
    signedAt: iso(e.signed_at),
    createdAt: iso(e.created_at) as string,
  }));

  const heirAttestations: SourceHeirAttestation[] = heirRows.map((h) => ({
    subjectId: h.subject_id,
    id: h.id,
    relationship: h.relationship,
    statementVersion: h.statement_version,
    attestedAt: iso(h.attested_at) as string,
    revokedAt: iso(h.revoked_at),
    revokeReason: h.revoke_reason,
  }));

  return {
    rows: {
      subject: { id: subject.id, displayName: subject.display_name },
      assets,
      segments,
      claims,
      consentEvents,
      heirAttestations,
    },
    scopeJson: exportRow.scope_manifest,
    lifecycle: subject.lifecycle_state,
    consentLive: exportConsentLive(consent, new Date()),
  };
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Builds the archive for one export and stores it. Returns READY with the object's checksum, or FAILED with a fixed
 * code. It does not throw for build problems: a thrown error would retry a job that cannot succeed.
 */
export async function buildSubjectExportArchive(input: ExportJobInput, now: Date = new Date()): Promise<ExportBuildOutcome> {
  try {
    const collected = await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, (tx) => collectSubjectRows(tx, input));
    if (CLOSED_LIFECYCLE.has(collected.lifecycle)) throw new ExportBuildError("subject_closed", "subject lifecycle is closed");
    if (!collected.consentLive) throw new ExportBuildError("consent_withdrawn", "export consent is not active");
    const scope = ExportScopeSchema.parse((collected.scopeJson as { scope?: unknown } | null)?.scope ?? {});

    const plan: ExportPlan = planSubjectExport({ rows: collected.rows, scope, maxOriginalBytes: EXPORT_MAX_BYTES });

    const originals = new Map<string, Uint8Array>();
    for (const original of plan.originals) {
      try {
        const bytes = await readObjectBytes({ key: original.objectKey, bucket: original.bucket, maxBytes: original.sizeBytes });
        originals.set(original.assetId, bytes);
      } catch (err) {
        if (err instanceof ExportBuildError) throw err;
        throw new ExportBuildError("storage_unavailable", "an original could not be read from storage");
      }
    }

    const { entries, manifest } = assembleSubjectArchive({ plan, originals, generatedAt: now.toISOString() });
    const archive = writeZip(entries, now.toISOString());
    const archiveSha = sha256Hex(archive);

    const exportKey = subjectExportObjectKey(input.workspaceId, input.subjectId, input.exportId);
    let stored: { bucket: string };
    try {
      stored = await putObjectBytes({ key: exportKey, bytes: archive, contentType: "application/zip" });
    } catch {
      throw new ExportBuildError("storage_unavailable", "the archive could not be stored");
    }

    const manifestEntry = entries.find((e) => e.path === "manifest.json");
    const manifestSha = manifestEntry ? sha256Hex(manifestEntry.data) : null;
    const counts = manifest.counts;

    const ready = await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, (tx) =>
      tx
        .updateTable("exports")
        .set({
          state: "READY",
          bucket: stored.bucket,
          object_key: exportKey,
          byte_size: archive.byteLength,
          sha256: archiveSha,
          manifest_sha256: manifestSha,
          expires_at: sql`now() + make_interval(days => ${EXPORT_RETENTION_DAYS})`,
          finished_at: sql`now()`,
          scope_manifest: { scope, counts },
          failure_code: null,
        })
        .where("id", "=", input.exportId)
        .where("workspace_id", "=", input.workspaceId)
        .where("subject_id", "=", input.subjectId)
        .where("state", "=", "BUILDING")
        .executeTakeFirst(),
    );
    if (Number(ready.numUpdatedRows) !== 1) throw new ExportBuildError("build_failed", "export was no longer building");
    return { status: "READY", byteSize: archive.byteLength, sha256: archiveSha, counts };
  } catch (err) {
    const code: ExportFailureCode = err instanceof ExportBuildError ? err.code : "build_failed";
    await markExportFailed(input, code);
    return { status: "FAILED", failureCode: code };
  }
}

/** Records a failure code on an export that has not finished. Conditional, so a finished export is never rewritten. */
export async function markExportFailed(input: ExportJobInput, code: ExportFailureCode): Promise<void> {
  await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, (tx) =>
    tx
      .updateTable("exports")
      .set({ state: "FAILED", failure_code: code, finished_at: sql`now()` })
      .where("id", "=", input.exportId)
      .where("workspace_id", "=", input.workspaceId)
      .where("subject_id", "=", input.subjectId)
      .where("state", "in", ["REQUESTED", "BUILDING"])
      .execute(),
  );
}
