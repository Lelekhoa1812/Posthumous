import { sql, withJob, type JobScope, type Tx } from "@posthumous/db";
import { sha256Hex } from "@posthumous/storage";
import { sha256Canonical } from "./hash";
import { checkSnapshotIntegrity, compileRetrievalUnits, type CompileClaim, type CompileSegment } from "./compile";
import { DEFAULT_EMBEDDING_MODEL_ID, type PassageEmbedder } from "./embedder";
import { MemoryError } from "./errors";
import { TEXT_PIPELINE_VERSION } from "./prompts";
import type { CompiledUnit, SnapshotBuildResult } from "./types";

type Loaded = {
  workspaceId: string;
  segments: CompileSegment[];
  claims: CompileClaim[];
  fingerprint: string;
};

function vectorLiteral(values: number[]): string {
  const parts = values.map((value) => {
    if (!Number.isFinite(value)) throw new MemoryError("invalid", "embedding_not_finite");
    return String(value);
  });
  return `[${parts.join(",")}]`;
}

function rejectMock(embed: PassageEmbedder): void {
  if (/mock|fake|cassette/i.test(embed.name)) throw new MemoryError("invalid", "mock_adapter");
}

async function loadApproved(tx: Tx, scope: JobScope, subjectId: string): Promise<Loaded> {
  const subject = await tx.selectFrom("subjects").select(["id", "workspace_id"]).where("id", "=", subjectId).executeTakeFirst();
  if (!subject) throw new MemoryError("not_found", "subject_not_found");
  if (subject.workspace_id !== scope.workspaceId) throw new MemoryError("forbidden", "scope_mismatch");
  if (scope.subjectId && scope.subjectId !== subjectId) throw new MemoryError("forbidden", "scope_mismatch");

  const segmentRows = await sql<{
    id: string;
    asset_id: string;
    seq: number;
    native_text: string | null;
    review_state: string;
    authored_by_subject: boolean;
    audience_id: string | null;
    kind: string;
    version: number;
    time_from: string | null;
    time_to: string | null;
  }>`
    select s.id, s.asset_id, s.seq, s.native_text, s.review_state, s.authored_by_subject, s.audience_id, s.kind, s.version,
      to_char(a.source_date_from, 'YYYY-MM-DD') as time_from,
      to_char(a.source_date_to, 'YYYY-MM-DD') as time_to
    from segments s
    join assets a on a.id = s.asset_id
    where s.subject_id = ${subjectId}::uuid and s.review_state = 'APPROVED'
    order by s.asset_id, s.seq
  `.execute(tx);

  const versions = await tx
    .selectFrom("asset_versions")
    .innerJoin("assets", "assets.id", "asset_versions.asset_id")
    .select(["asset_versions.asset_id", "asset_versions.version", "asset_versions.metadata_json"])
    .where("assets.subject_id", "=", subjectId)
    .execute();
  const languageByAsset = new Map<string, string | null>();
  for (const version of versions.sort((a, b) => a.version - b.version)) {
    const language = version.metadata_json && typeof version.metadata_json === "object" ? (version.metadata_json as Record<string, unknown>).language : null;
    languageByAsset.set(version.asset_id, typeof language === "string" ? language : null);
  }

  const segments: CompileSegment[] = segmentRows.rows.map((row) => ({
    id: row.id,
    subjectId,
    assetId: row.asset_id,
    seq: row.seq,
    nativeText: row.native_text ?? "",
    reviewState: row.review_state,
    authoredBySubject: row.authored_by_subject,
    audienceId: row.audience_id,
    language: languageByAsset.get(row.asset_id) ?? null,
    timeFrom: row.time_from,
    timeTo: row.time_to,
    kind: row.kind,
    version: row.version,
  }));

  const claimRows = await sql<{
    id: string;
    statement: string;
    review_state: string;
    sensitivity: string;
    assertion_kind: string;
    audience_id: string | null;
    version: number;
    time_from: string | null;
    time_to: string | null;
    segment_id: string;
  }>`
    select c.id, c.statement, c.review_state, c.sensitivity, c.assertion_kind, c.audience_id, c.version,
      to_char(c.valid_from, 'YYYY-MM-DD') as time_from,
      to_char(c.valid_to, 'YYYY-MM-DD') as time_to,
      e.segment_id
    from claims c
    join claim_evidence e on e.claim_id = c.id and e.role = 'supports'
    where c.subject_id = ${subjectId}::uuid and c.review_state = 'APPROVED'
  `.execute(tx);

  const byClaim = new Map<string, CompileClaim>();
  for (const row of claimRows.rows) {
    const current = byClaim.get(row.id);
    const support = current?.supportSegmentIds ?? [];
    if (!support.includes(row.segment_id)) support.push(row.segment_id);
    const segment = segments.find((item) => item.id === row.segment_id);
    byClaim.set(row.id, {
      id: row.id,
      subjectId,
      statement: row.statement,
      reviewState: row.review_state,
      sensitivity: row.sensitivity,
      assertionKind: row.assertion_kind,
      audienceId: row.audience_id,
      language: segment?.language ?? null,
      timeFrom: row.time_from ?? segment?.timeFrom ?? null,
      timeTo: row.time_to ?? segment?.timeTo ?? null,
      version: row.version,
      supportSegmentIds: support,
    });
  }
  const claims = [...byClaim.values()];
  const fingerprint = sha256Canonical({
    segments: segments.map((segment) => [segment.id, segment.reviewState, segment.authoredBySubject, segment.seq, sha256Hex(segment.nativeText)]),
    claims: claims.map((claim) => [claim.id, claim.reviewState, claim.sensitivity, sha256Hex(claim.statement), [...claim.supportSegmentIds].sort()]),
  });
  return { workspaceId: subject.workspace_id, segments, claims, fingerprint };
}

async function insertSnapshot(
  tx: Tx,
  subjectId: string,
  loaded: Loaded,
  units: CompiledUnit[],
  vectors: number[][],
  modelId: string,
  dimensions: number,
): Promise<SnapshotBuildResult> {
  await tx.selectFrom("subjects").select("id").where("id", "=", subjectId).forUpdate().executeTakeFirst();
  const again = await loadApproved(tx, { workspaceId: loaded.workspaceId, subjectId }, subjectId);
  if (again.fingerprint !== loaded.fingerprint) throw new MemoryError("conflict", "snapshot_stale");
  const dimsOk = vectors.length === units.length && vectors.every((vector) => vector.length === dimensions);
  const integrity = checkSnapshotIntegrity(units, {
    subjectId,
    segments: again.segments,
    claims: again.claims,
    embeddingCount: dimsOk ? vectors.length : -1,
  });
  const workspace = await tx.selectFrom("workspaces").select(["policy_version"]).where("id", "=", loaded.workspaceId).executeTakeFirst();
  const maxVersion = await tx
    .selectFrom("snapshots")
    .select((eb) => eb.fn.max("version").as("max_version"))
    .where("subject_id", "=", subjectId)
    .executeTakeFirst();
  const version = Number(maxVersion?.max_version ?? 0) + 1;
  const snapshot = await tx
    .insertInto("snapshots")
    .values({
      workspace_id: loaded.workspaceId,
      subject_id: subjectId,
      version,
      manifest_sha256: null,
      manifest_blob_id: null,
      manifest: null,
      policy_version: workspace?.policy_version ?? "pilot-2026-12",
      persona_version_id: null,
      embedding_model_id: modelId,
      status: "DRAFT",
      eval_run_id: null,
      approved_by: null,
      published_at: null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  const unitIds: string[] = [];
  if (integrity.ok) {
    const segmentVersion = new Map(again.segments.map((segment) => [segment.id, segment.version]));
    const claimVersion = new Map(again.claims.map((claim) => [claim.id, claim.version]));
    const memberSegments = new Set<string>();
    const memberClaims = new Set<string>();
    for (let i = 0; i < units.length; i++) {
      const unit = units[i]!;
      const vector = vectors[i];
      if (!vector) throw new MemoryError("invalid", "embedding_missing");
      const inserted = await tx
        .insertInto("retrieval_units")
        .values({
          workspace_id: loaded.workspaceId,
          subject_id: subjectId,
          snapshot_id: snapshot.id,
          unit_kind: unit.unitKind,
          source_segment_ids: unit.sourceSegmentIds,
          claim_ids: unit.claimIds,
          text: unit.text,
          language: unit.language,
          audience_id: unit.audienceId,
          time_from: unit.timeFrom,
          time_to: unit.timeTo,
          authored_by_subject: unit.authoredBySubject,
          state: "ACTIVE",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      unitIds.push(inserted.id);
      await sql`
        insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
        values (${loaded.workspaceId}, ${inserted.id}, ${modelId}, cast(${vectorLiteral(vector)} as vector))
      `.execute(tx);
      for (const segmentId of unit.sourceSegmentIds) memberSegments.add(segmentId);
      for (const claimId of unit.claimIds) memberClaims.add(claimId);
    }
    for (const segmentId of memberSegments) {
      await tx
        .insertInto("snapshot_members")
        .values({
          workspace_id: loaded.workspaceId,
          snapshot_id: snapshot.id,
          object_type: "SEGMENT",
          object_id: segmentId,
          object_version: segmentVersion.get(segmentId) ?? 1,
        })
        .execute();
    }
    for (const claimId of memberClaims) {
      await tx
        .insertInto("snapshot_members")
        .values({
          workspace_id: loaded.workspaceId,
          snapshot_id: snapshot.id,
          object_type: "CLAIM",
          object_id: claimId,
          object_version: claimVersion.get(claimId) ?? 1,
        })
        .execute();
    }
  }

  const manifest = {
    pipelineVersion: TEXT_PIPELINE_VERSION,
    embeddingModelId: modelId,
    unitIds,
    failures: integrity.failures,
  };
  const configSha = sha256Canonical({ pipeline: TEXT_PIPELINE_VERSION, embeddingModelId: modelId });
  const evalRun = await tx
    .insertInto("eval_runs")
    .values({
      workspace_id: loaded.workspaceId,
      snapshot_id: snapshot.id,
      component: "snapshot_integrity",
      dataset_version: TEXT_PIPELINE_VERSION,
      config_sha256: configSha,
      metrics_json: { units: units.length, embedded: integrity.ok ? unitIds.length : 0, failures: integrity.failures },
      gate_result: integrity.ok ? "PASS" : "FAIL",
      report_ref: null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await tx
    .updateTable("snapshots")
    .set({
      status: integrity.ok ? "EVALUATING" : "DRAFT",
      eval_run_id: evalRun.id,
      manifest,
      manifest_sha256: sha256Canonical(manifest),
    })
    .where("id", "=", snapshot.id)
    .execute();

  return {
    snapshotId: snapshot.id,
    version,
    units: integrity.ok ? unitIds.length : 0,
    embedded: integrity.ok ? unitIds.length : 0,
    embeddingModelId: modelId,
    integrity,
  };
}

/** Compile approved evidence into a new draft snapshot, embed it, and record the integrity gate. */
export async function buildSnapshot(
  jobScope: JobScope,
  subjectId: string,
  deps: { embed: PassageEmbedder; embeddingModelId?: string },
): Promise<SnapshotBuildResult> {
  rejectMock(deps.embed);
  const modelId = deps.embeddingModelId ?? DEFAULT_EMBEDDING_MODEL_ID;
  const scope = { ...jobScope, subjectId };
  const loaded = await withJob(scope, (tx) => loadApproved(tx, scope, subjectId));
  const units = compileRetrievalUnits({ segments: loaded.segments, claims: loaded.claims });
  const vectors = units.length === 0 ? [] : await deps.embed(units.map((unit) => unit.text), "passage");
  return withJob(scope, async (tx) => {
    const model = await tx.selectFrom("embedding_models").select(["dimensions", "state"]).where("id", "=", modelId).executeTakeFirst();
    if (!model || model.state !== "ACTIVE") throw new MemoryError("invalid", "embedding_model");
    return insertSnapshot(tx, subjectId, loaded, units, vectors, modelId, model.dimensions);
  });
}
