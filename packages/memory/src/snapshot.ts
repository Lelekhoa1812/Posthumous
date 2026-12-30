import { hasContextHeaderColumns, sql, withJob, type JobScope, type Tx } from "@posthumous/db";
import { sha256Hex } from "@posthumous/storage";
import { sha256Canonical } from "./hash";
import { checkSnapshotIntegrity, compileRetrievalUnits, embeddingTextForUnit, type CompileClaim, type CompileSegment } from "./compile";
import { DEFAULT_EMBEDDING_MODEL_ID, type PassageEmbedder } from "./embedder";
import { MemoryError } from "./errors";
import { personaEvidenceIsCurrent } from "./idiolect/persona";
import { TEXT_PIPELINE_VERSION } from "./prompts";
import { planEmbeddingCopy } from "./scope";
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

  const hasHeader = await hasContextHeaderColumns(tx);
  const segHeaderCol = hasHeader ? sql.raw("s.context_header") : sql.raw("null::text as context_header");
  const segmentRows = await sql<{
    id: string;
    asset_id: string;
    seq: number;
    native_text: string | null;
    context_header: string | null;
    review_state: string;
    authored_by_subject: boolean;
    audience_id: string | null;
    kind: string;
    version: number;
    time_from: string | null;
    time_to: string | null;
  }>`
    select s.id, s.asset_id, s.seq, s.native_text, ${segHeaderCol}, s.review_state, s.authored_by_subject, s.audience_id, s.kind, s.version,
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
  const metaByAsset = new Map<string, { language: string | null; authorship: "SUBJECT" | "CONTRIBUTOR" | null }>();
  for (const version of versions.sort((a, b) => a.version - b.version)) {
    const meta = version.metadata_json && typeof version.metadata_json === "object" ? (version.metadata_json as Record<string, unknown>) : {};
    const authorship = meta.authorship;
    metaByAsset.set(version.asset_id, {
      language: typeof meta.language === "string" ? meta.language : null,
      authorship: authorship === "SUBJECT" || authorship === "CONTRIBUTOR" ? authorship : null,
    });
  }

  const segments: CompileSegment[] = segmentRows.rows.map((row) => ({
    id: row.id,
    subjectId,
    assetId: row.asset_id,
    seq: row.seq,
    nativeText: row.native_text ?? "",
    contextHeader: row.context_header ?? null,
    reviewState: row.review_state,
    authoredBySubject: row.authored_by_subject,
    authorship: metaByAsset.get(row.asset_id)?.authorship ?? null,
    audienceId: row.audience_id,
    language: metaByAsset.get(row.asset_id)?.language ?? null,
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
    quote: string | null;
    quote_char_start: number | null;
    quote_char_end: number | null;
  }>`
    select c.id, c.statement, c.review_state, c.sensitivity, c.assertion_kind, c.audience_id, c.version,
      to_char(c.valid_from, 'YYYY-MM-DD') as time_from,
      to_char(c.valid_to, 'YYYY-MM-DD') as time_to,
      e.segment_id, e.quote, e.quote_char_start, e.quote_char_end
    from claims c
    join claim_evidence e on e.claim_id = c.id and e.role = 'supports'
    where c.subject_id = ${subjectId}::uuid and c.review_state in ('APPROVED', 'RESTRICTED')
  `.execute(tx);

  const byClaim = new Map<string, CompileClaim>();
  for (const row of claimRows.rows) {
    const current = byClaim.get(row.id);
    const support = current?.supportSegmentIds ?? [];
    if (!support.includes(row.segment_id)) support.push(row.segment_id);
    const evidence = [
      ...(current?.evidence ?? []),
      { segmentId: row.segment_id, quote: row.quote, start: row.quote_char_start, end: row.quote_char_end },
    ];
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
      // A claim's time is its event time. The document date says when it was written, not when it happened
      // (critique M3-11): a 1950 memory written in 1995 is not a 1995 event. Unresolved stays null.
      timeFrom: row.time_from ?? null,
      timeTo: row.time_to ?? null,
      version: row.version,
      supportSegmentIds: support,
      evidence,
    });
  }
  const claims = [...byClaim.values()];
  const fingerprint = sha256Canonical({
    segments: segments.map((segment) => [
      segment.id,
      segment.reviewState,
      segment.authoredBySubject,
      segment.authorship ?? "",
      segment.seq,
      sha256Hex(segment.nativeText),
      segment.contextHeader ?? "",
    ]),
    claims: claims.map((claim) => [claim.id, claim.reviewState, claim.sensitivity, sha256Hex(claim.statement), [...claim.supportSegmentIds].sort()]),
    // A restricted quote decides which sentences a window keeps, so a change to it must change the snapshot.
    restricted: claims
      .filter((claim) => claim.reviewState === "RESTRICTED")
      .flatMap((claim) => (claim.evidence ?? []).map((item) => [claim.id, item.segmentId, sha256Hex(item.quote ?? ""), item.start, item.end])),
  });
  return { workspaceId: subject.workspace_id, segments, claims, fingerprint };
}

/**
 * The persona a new snapshot speaks with: the approved one for all listeners, in the memorial's own language when
 * there is one, and only while every passage it learned from is still usable. A group persona is not attached: a
 * snapshot holds one persona for everyone who talks to it.
 */
async function publishablePersona(tx: Tx, subjectId: string): Promise<string | null> {
  const subject = await tx.selectFrom("subjects").select("locale").where("id", "=", subjectId).executeTakeFirst();
  const rows = await tx
    .selectFrom("persona_versions")
    .select(["id", "locale", "evidence_manifest"])
    .where("subject_id", "=", subjectId)
    .where("state", "=", "APPROVED")
    .where("relationship_scope", "is", null)
    .orderBy("created_at", "desc")
    .execute();
  const own = subject?.locale;
  const preferred = [...rows].sort((a, b) => Number(b.locale.split("-")[0] === own) - Number(a.locale.split("-")[0] === own));
  for (const row of preferred) {
    if (await personaEvidenceIsCurrent(tx, subjectId, null, row.evidence_manifest)) return row.id;
  }
  return null;
}

async function insertSnapshot(
  tx: Tx,
  subjectId: string,
  loaded: Loaded,
  units: CompiledUnit[],
  vectors: (number[] | null)[],
  modelId: string,
  dimensions: number,
  copy: { hits: number; misses: number },
): Promise<SnapshotBuildResult> {
  await tx.selectFrom("subjects").select("id").where("id", "=", subjectId).forUpdate().executeTakeFirst();
  const again = await loadApproved(tx, { workspaceId: loaded.workspaceId, subjectId }, subjectId);
  if (again.fingerprint !== loaded.fingerprint) throw new MemoryError("conflict", "snapshot_stale");
  const dimsOk = vectors.length === units.length && vectors.every((vector) => vector === null || vector.length === dimensions);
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
      persona_version_id: await publishablePersona(tx, subjectId),
      embedding_model_id: modelId,
      status: "DRAFT",
      eval_run_id: null,
      approved_by: null,
      published_at: null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  const hasHeader = await hasContextHeaderColumns(tx);
  const unitIds: string[] = [];
  if (integrity.ok) {
    const segmentVersion = new Map(again.segments.map((segment) => [segment.id, segment.version]));
    const claimVersion = new Map(again.claims.map((claim) => [claim.id, claim.version]));
    const memberSegments = new Set<string>();
    const memberClaims = new Set<string>();
    for (let i = 0; i < units.length; i++) {
      const unit = units[i]!;
      const vector = vectors[i];
      if (vector === undefined) throw new MemoryError("invalid", "embedding_missing");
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
          ...(hasHeader && unit.contextHeader ? { context_header: unit.contextHeader } : {}),
          language: unit.language,
          audience_id: unit.audienceId,
          time_from: unit.timeFrom,
          time_to: unit.timeTo,
          authored_by_subject: unit.authoredBySubject,
          sensitivity: unit.sensitivity,
          text_sha256: Buffer.from(unit.textSha256, "hex"),
          state: "ACTIVE",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      unitIds.push(inserted.id);
      if (vector === null) {
        const copied = await copyPriorVectorQuery(loaded.workspaceId, subjectId, modelId, dimensions, inserted.id, unit.textSha256).execute(tx);
        // A prior vector erased between the plan and this insert leaves no row: fail the build rather than store a unit with no vector.
        if (copied.rows.length !== 1) throw new MemoryError("invalid", "embedding_missing");
      } else {
        await sql`
          insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
          values (${loaded.workspaceId}, ${inserted.id}, ${modelId}, cast(${vectorLiteral(vector)} as vector))
        `.execute(tx);
      }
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
      metrics_json: {
        units: units.length,
        embedded: integrity.ok ? copy.misses : 0,
        embeddingCopyHits: integrity.ok ? copy.hits : 0,
        failures: integrity.failures,
      },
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
    embedded: integrity.ok ? copy.misses : 0,
    embeddingCopyHits: integrity.ok ? copy.hits : 0,
    embeddingModelId: modelId,
    integrity,
  };
}

/**
 * Egress rule: a stored embedding is 2048 numbers, about 20 KB as text. It is never selected into the client.
 * Reuse happens inside the database (copyPriorVectorQuery). The client only learns which text hashes can be copied.
 */
export function priorHashesQuery(workspaceId: string, subjectId: string, modelId: string, dimensions: number, hashes: readonly string[]) {
  return sql<{ hash: string }>`
    select distinct encode(u.text_sha256, 'hex') as hash
    from retrieval_units u
    join unit_embeddings e on e.unit_id = u.id and e.embedding_model_id = ${modelId}::text
    where u.workspace_id = ${workspaceId}::uuid
      and u.subject_id = ${subjectId}::uuid
      and vector_dims(e.embedding) = ${dimensions}::int
      and u.text_sha256 in (select decode(h, 'hex') from unnest(${hashes as string[]}::text[]) as h)
  `;
}

/** Copy the newest vector with this text hash into the new unit, server side. One row means the copy happened. */
export function copyPriorVectorQuery(
  workspaceId: string,
  subjectId: string,
  modelId: string,
  dimensions: number,
  unitId: string,
  hash: string,
) {
  return sql<{ unit_id: string }>`
    insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
    select ${workspaceId}::uuid, ${unitId}::uuid, ${modelId}::text, e.embedding
    from retrieval_units u
    join unit_embeddings e on e.unit_id = u.id and e.embedding_model_id = ${modelId}::text
    where u.workspace_id = ${workspaceId}::uuid
      and u.subject_id = ${subjectId}::uuid
      and u.text_sha256 = decode(${hash}::text, 'hex')
      and u.id <> ${unitId}::uuid
      and vector_dims(e.embedding) = ${dimensions}::int
    order by u.created_at desc
    limit 1
    returning unit_id
  `;
}

/** Compile approved evidence into a new draft snapshot. Copy unchanged vectors. Embed the misses. */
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
  const model = await withJob(scope, (tx) =>
    tx.selectFrom("embedding_models").select(["dimensions", "state"]).where("id", "=", modelId).executeTakeFirst(),
  );
  if (!model || model.state !== "ACTIVE") throw new MemoryError("invalid", "embedding_model");
  const hashes = [...new Set(units.map((unit) => unit.textSha256))];
  const copyable = new Set<string>(
    hashes.length === 0
      ? []
      : (await withJob(scope, (tx) => priorHashesQuery(loaded.workspaceId, subjectId, modelId, model.dimensions, hashes).execute(tx))).rows.map((row) => row.hash),
  );
  const plan = planEmbeddingCopy(units, copyable);
  const missAt = new Map<string, number>();
  const missTexts: string[] = [];
  for (const index of plan.missIndexes) {
    const unit = units[index];
    if (!unit || missAt.has(unit.textSha256)) continue;
    missAt.set(unit.textSha256, missTexts.length);
    missTexts.push(embeddingTextForUnit(unit));
  }
  const fresh = missTexts.length === 0 ? [] : await deps.embed(missTexts, "passage");
  if (fresh.length !== missTexts.length) throw new MemoryError("invalid", "embedding_missing");
  const freshByHash = new Map<string, number[]>();
  for (const [hash, at] of missAt) {
    const vector = fresh[at];
    if (!vector || vector.length !== model.dimensions || vector.some((value) => !Number.isFinite(value))) {
      throw new MemoryError("invalid", "embedding_missing");
    }
    freshByHash.set(hash, vector);
  }
  const vectors = units.map((unit, index) => {
    if (plan.copy[index]) return null;
    const vector = freshByHash.get(unit.textSha256);
    if (!vector) throw new MemoryError("invalid", "embedding_missing");
    return vector;
  });
  return withJob(scope, async (tx) => {
    const current = await tx.selectFrom("embedding_models").select(["dimensions", "state"]).where("id", "=", modelId).executeTakeFirst();
    if (!current || current.state !== "ACTIVE" || current.dimensions !== model.dimensions) {
      throw new MemoryError("invalid", "embedding_model");
    }
    return insertSnapshot(tx, subjectId, loaded, units, vectors, modelId, model.dimensions, {
      hits: plan.hits,
      misses: units.length - plan.hits,
    });
  });
}
