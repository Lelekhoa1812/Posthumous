/**
 * The export build job's database and storage steps (F08, BUILD_STATE B08). The durable workflow in
 * apps/web/workflows/build-export.ts calls these inside its steps. Every database access runs under withJob and is
 * scoped to the export's workspace and subject. Storage reads and writes happen outside any transaction.
 *
 * State path: REQUESTED -> BUILDING -> READY | FAILED. The claim and every write after it are conditional on the prior
 * state, so a retried step cannot move an export twice. A READY export is final: a repeated run returns that result
 * and writes nothing, and the archive's generatedAt comes from the first claim, so a retry would produce the same bytes.
 */
import {
  EXPORT_IN_FLIGHT_STALE_MINUTES,
  EXPORT_MAX_BYTES,
  EXPORT_RETENTION_DAYS,
  ExportCountsSchema,
  ExportScopeSchema,
  type ExportCounts,
  type ExportFailureCode,
} from "@posthumous/contracts";
import { sql, withJob, type Tx } from "@posthumous/db";
import { bucketName, deleteObjectWithReceipt, putObjectBytes, readObjectBytes, subjectExportObjectKey } from "@posthumous/storage";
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

/** What the claim decided. CLAIMED means this run builds; the others mean a repeated run must do nothing more. */
export type ExportClaimOutcome =
  | { status: "CLAIMED" }
  | { status: "READY" }
  | { status: "FAILED"; failureCode: ExportFailureCode }
  | { status: "SKIPPED" };

/** Lifecycle states in which an archive is not built: the subject is under dispute, deletion or deleted. */
const CLOSED_LIFECYCLE = new Set(["FROZEN", "DELETION_PENDING", "DELETED"]);

/** Reads the subject's policy epoch under a share lock, so a concurrent security change waits for this transaction. */
async function lockSubjectEpoch(tx: Tx, subjectId: string): Promise<number> {
  const result = await sql<{ epoch: number | string }>`select app.lock_subject_epoch(${subjectId}::uuid) as epoch`.execute(tx);
  return Number(result.rows[0]?.epoch);
}

/**
 * Claims an export for building. A REQUESTED export is moved to BUILDING under the subject's current epoch. A BUILDING
 * export (an earlier attempt that did not finish) is claimed again by the same export, and keeps its first start time.
 *
 * The claim refuses in three cases, each recorded as FAILED with a code: the request is older than the stale window
 * (build_timeout), the subject's epoch has moved since the requester asked (export_stale), or the export is already
 * finished (READY is returned, so a repeated run stops).
 */
export async function claimExportForBuild(input: ExportJobInput): Promise<ExportClaimOutcome> {
  return withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, async (tx) => {
    const epoch = await lockSubjectEpoch(tx, input.subjectId);
    const row = await tx
      .selectFrom("exports")
      .select([
        "state",
        "requested_policy_epoch",
        sql<boolean>`created_at < now() - make_interval(mins => ${EXPORT_IN_FLIGHT_STALE_MINUTES})`.as("stale"),
      ])
      .where("id", "=", input.exportId)
      .where("workspace_id", "=", input.workspaceId)
      .where("subject_id", "=", input.subjectId)
      .executeTakeFirst();
    if (!row) return { status: "SKIPPED" } as const;
    if (row.state === "READY") return { status: "READY" } as const;
    if (row.state !== "REQUESTED" && row.state !== "BUILDING") return { status: "SKIPPED" } as const;

    const refusal: ExportFailureCode | null = row.stale
      ? "build_timeout"
      : row.requested_policy_epoch === null || Number(row.requested_policy_epoch) !== epoch
        ? "export_stale"
        : null;
    if (refusal) {
      await tx
        .updateTable("exports")
        .set({ state: "FAILED", failure_code: refusal, finished_at: sql`now()` })
        .where("id", "=", input.exportId)
        .where("workspace_id", "=", input.workspaceId)
        .where("subject_id", "=", input.subjectId)
        .where("state", "in", ["REQUESTED", "BUILDING"])
        .execute();
      return { status: "FAILED", failureCode: refusal } as const;
    }

    const claimed = await tx
      .updateTable("exports")
      .set({ state: "BUILDING", policy_epoch: epoch, build_started_at: sql`coalesce(build_started_at, now())` })
      .where("id", "=", input.exportId)
      .where("workspace_id", "=", input.workspaceId)
      .where("subject_id", "=", input.subjectId)
      .where("state", "in", ["REQUESTED", "BUILDING"])
      .executeTakeFirst();
    return Number(claimed.numUpdatedRows) === 1 ? ({ status: "CLAIMED" } as const) : ({ status: "SKIPPED" } as const);
  });
}

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** What the build reads about its own export row. */
export type ExportRowState = {
  state: string;
  scopeJson: unknown;
  buildStartedAt: string | null;
  policyEpoch: number | null;
  byteSize: number | null;
  sha256: string | null;
  failureCode: string | null;
};

/**
 * Reads everything the archive may hold for one subject. Each query filters on the subject, and the worker policy
 * adds the job's workspace and subject. Rows come back as plain values, not as the database's row objects.
 */
export async function collectSubjectRows(
  tx: Tx,
  input: ExportJobInput,
): Promise<{
  rows: ExportSourceRows;
  lifecycle: string;
  consentLive: boolean;
  exportRow: ExportRowState;
}> {
  const subject = await tx
    .selectFrom("subjects")
    .select(["id", "display_name", "lifecycle_state"])
    .where("id", "=", input.subjectId)
    .where("workspace_id", "=", input.workspaceId)
    .executeTakeFirstOrThrow();

  const exportRow = await tx
    .selectFrom("exports")
    .select(["state", "scope_manifest", "build_started_at", "policy_epoch", "byte_size", "sha256", "failure_code"])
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
    .select((eb) =>
      eb
        .exists(eb.selectFrom("uploads").select("uploads.id").whereRef("uploads.asset_id", "=", "a.id"))
        .as("uploaded_file"),
    )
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
    .select([
      "id",
      "subject_id",
      "statement",
      "predicate",
      "assertion_kind",
      "event_time_precision",
      // DATE columns are formatted by the database, so the driver never turns them into a JS Date.
      sql<string | null>`to_char(valid_from, 'YYYY-MM-DD')`.as("valid_from_text"),
      sql<string | null>`to_char(valid_to, 'YYYY-MM-DD')`.as("valid_to_text"),
      "version",
      "review_state",
      "created_at",
    ])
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
    uploadedFile: Boolean(a.uploaded_file),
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
    validFrom: c.valid_from_text,
    validTo: c.valid_to_text,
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
    lifecycle: subject.lifecycle_state,
    consentLive: exportConsentLive(consent, new Date()),
    exportRow: {
      state: exportRow.state,
      scopeJson: exportRow.scope_manifest,
      buildStartedAt: iso(exportRow.build_started_at),
      policyEpoch: exportRow.policy_epoch === null ? null : Number(exportRow.policy_epoch),
      byteSize: exportRow.byte_size === null ? null : Number(exportRow.byte_size),
      sha256: exportRow.sha256,
      failureCode: exportRow.failure_code,
    },
  };
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The archive's counts and scope, as the export row stores them. */
function storedCounts(scopeJson: unknown): ExportCounts {
  return ExportCountsSchema.parse((scopeJson as { counts?: unknown } | null)?.counts);
}

/**
 * Builds the archive for one export and stores it. Returns READY with the object's checksum, or FAILED with a fixed
 * code. It does not throw for build problems: a thrown error would retry a job that cannot succeed.
 *
 * Idempotent: an export already READY returns its stored result and stores nothing. generatedAt is the claim's start
 * time, so an attempt that is retried before READY writes the same bytes. The READY write rechecks the subject's
 * epoch and refuses (export_stale) if it has moved since the claim.
 */
export async function buildSubjectExportArchive(input: ExportJobInput): Promise<ExportBuildOutcome> {
  let stagedObject: { key: string; bucket: string } | null = null;
  try {
    const collected = await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, (tx) => collectSubjectRows(tx, input));
    const current = collected.exportRow;
    if (current.state === "READY" && current.byteSize !== null && current.sha256 !== null) {
      return { status: "READY", byteSize: current.byteSize, sha256: current.sha256, counts: storedCounts(current.scopeJson) };
    }
    if (current.state !== "BUILDING" || current.buildStartedAt === null || current.policyEpoch === null) {
      throw new ExportBuildError("build_failed", "export is not building");
    }
    if (CLOSED_LIFECYCLE.has(collected.lifecycle)) throw new ExportBuildError("subject_closed", "subject lifecycle is closed");
    if (!collected.consentLive) throw new ExportBuildError("consent_withdrawn", "export consent is not active");

    const stored = (current.scopeJson ?? {}) as { scope?: unknown; authority?: unknown };
    const scope = ExportScopeSchema.parse(stored.scope ?? {});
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

    const generatedAt = current.buildStartedAt;
    const { entries, manifest } = assembleSubjectArchive({ plan, originals, generatedAt });
    const archive = writeZip(entries, generatedAt);
    const archiveSha = sha256Hex(archive);

    const exportKey = subjectExportObjectKey(input.workspaceId, input.subjectId, input.exportId);
    const targetBucket = bucketName();
    // Persist (bucket, object_key) on the BUILDING row before uploading so a crash or stale failure never leaves an
    // untracked S3 orphan; migration 0040's orphan sweep will clean it up even if immediate delete fails.
    await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, (tx) =>
      tx
        .updateTable("exports")
        .set({ bucket: targetBucket, object_key: exportKey })
        .where("id", "=", input.exportId)
        .where("workspace_id", "=", input.workspaceId)
        .where("subject_id", "=", input.subjectId)
        .where("state", "=", "BUILDING")
        .execute(),
    );
    stagedObject = { key: exportKey, bucket: targetBucket };

    let storedBucket: { bucket: string };
    try {
      storedBucket = await putObjectBytes({ key: exportKey, bucket: targetBucket, bytes: archive, contentType: "application/zip" });
      stagedObject = { key: exportKey, bucket: storedBucket.bucket };
    } catch {
      throw new ExportBuildError("storage_unavailable", "the archive could not be stored");
    }

    const manifestEntry = entries.find((e) => e.path === "manifest.json");
    const manifestSha = manifestEntry ? sha256Hex(manifestEntry.data) : null;
    const counts = manifest.counts;

    const ready = await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, async (tx) => {
      const epoch = await lockSubjectEpoch(tx, input.subjectId);
      if (epoch !== current.policyEpoch) throw new ExportBuildError("export_stale", "subject changed while the archive was built");
      return tx
        .updateTable("exports")
        .set({
          state: "READY",
          bucket: storedBucket.bucket,
          object_key: exportKey,
          byte_size: archive.byteLength,
          sha256: archiveSha,
          manifest_sha256: manifestSha,
          expires_at: sql`now() + make_interval(days => ${EXPORT_RETENTION_DAYS})`,
          finished_at: sql`now()`,
          scope_manifest: { scope, authority: typeof stored.authority === "string" ? stored.authority : null, counts },
          failure_code: null,
        })
        .where("id", "=", input.exportId)
        .where("workspace_id", "=", input.workspaceId)
        .where("subject_id", "=", input.subjectId)
        .where("state", "=", "BUILDING")
        .executeTakeFirst();
    });
    if (Number(ready.numUpdatedRows) !== 1) throw new ExportBuildError("build_failed", "export was no longer building");
    return { status: "READY", byteSize: archive.byteLength, sha256: archiveSha, counts };
  } catch (err) {
    const code: ExportFailureCode = err instanceof ExportBuildError ? err.code : "build_failed";
    let objectCleared = false;
    if (stagedObject) {
      try {
        await deleteObjectWithReceipt({ key: stagedObject.key, bucket: stagedObject.bucket });
        objectCleared = true;
      } catch {
        // Best-effort cleanup: leave (bucket, object_key) on the FAILED row so migration 0040's orphan sweep retries.
      }
    }
    await markExportFailed(input, code, { clearObjectPointer: objectCleared });
    return { status: "FAILED", failureCode: code };
  }
}

/** Records a failure code on an export that has not finished. Conditional, so a finished export is never rewritten. */
export async function markExportFailed(
  input: ExportJobInput,
  code: ExportFailureCode,
  opts?: { clearObjectPointer?: boolean },
): Promise<void> {
  await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, (tx) =>
    tx
      .updateTable("exports")
      .set({
        state: "FAILED",
        failure_code: code,
        finished_at: sql`now()`,
        ...(opts?.clearObjectPointer ? { bucket: null, object_key: null } : {}),
      })
      .where("id", "=", input.exportId)
      .where("workspace_id", "=", input.workspaceId)
      .where("subject_id", "=", input.subjectId)
      .where("state", "in", ["REQUESTED", "BUILDING"])
      .execute(),
  );
}
