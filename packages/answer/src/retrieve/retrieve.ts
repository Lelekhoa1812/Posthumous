import { sql, type Tx } from "@posthumous/db";
import type { AssertionKind, DatePrecision } from "@posthumous/contracts";
import {
  DIVERSITY_CAP,
  EMBEDDING_HALFVEC_DIMS,
  EXACT_VECTOR_LIMIT,
  HNSW_EF_SEARCH,
  HNSW_ITERATIVE_SCAN,
  PACK_MAX,
  PER_PATH_LIMIT,
  RRF_K,
  TOKEN_BUDGET,
  TRIGRAM_THRESHOLD,
} from "./constants";
import {
  applyDiversity,
  collapseClaimsIntoWindows,
  compareScore,
  estimateTokens,
  packUnits,
  reciprocalRankFusion,
  rescoreUnits,
  selectVectorMode,
  type FusionUnit,
  type PathName,
} from "./fusion";
import { extractOrTerms } from "./terms";
import type { EvidencePack, EvidenceUnit, PackedClaim, RetrievalQuery, TurnScope } from "../types";

const DATE_PRECISIONS: readonly DatePrecision[] = ["UNKNOWN", "DECADE", "YEAR", "MONTH", "DAY"];
const ASSERTION_KINDS: readonly AssertionKind[] = ["SUBJECT_DIRECT", "THIRD_PARTY", "DOCUMENTED", "INFERRED"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UNIT_COLUMNS = sql`u.id, u.unit_kind, u.source_segment_ids, u.claim_ids, u.text, u.language, u.time_from, u.time_to, u.authored_by_subject`;

export type RetrievalTrace = {
  candidates: { fts: string[]; trigram: string[]; vector: string[] };
  /** Units dropped because the viewer cannot read the primary segment. Ids and text are not logged. */
  hiddenSegmentDrops: number;
  vectorMode: "exact" | "hnsw" | "skipped";
  authorizedUnitCount: number;
};

export type RetrieveOptions = {
  perPath?: number;
  trigramThreshold?: number;
  rrfK?: number;
  tokenBudget?: number;
  packMax?: number;
  diversityCap?: number;
  /** Authorized unit count at or below which vector search is exact. `0` forces HNSW. */
  exactVectorLimit?: number;
  hnswEfSearch?: number;
  /** Filled in place when present. Candidate ids are per path, before fusion. */
  trace?: RetrievalTrace;
};

export type RetrievalPlans = {
  /** Planner choice with default scan settings, for the vector branch this snapshot would take. */
  natural: { fts: string; trigram: string; vector: string };
  /** Same statements with sequential scans disabled, so the plan shows the index it can use. */
  index: { fts: string; trigram: string; vectorExact: string; vectorHnsw: string };
};

type UnitRow = {
  id: string;
  unit_kind: string;
  source_segment_ids: string[] | null;
  claim_ids: string[] | null;
  text: string;
  language: string | null;
  time_from: Date | string | null;
  time_to: Date | string | null;
  authored_by_subject: boolean;
};

type SegmentRow = {
  id: string;
  native_text: string | null;
  version: number;
  asset_id: string;
  authored_by_subject: boolean;
  start_ms: number | null;
  end_ms: number | null;
};

type AssetRow = {
  id: string;
  source_date_text: string | null;
  source_date_from: Date | string | null;
  source_date_to: Date | string | null;
  metadata_json: unknown;
};

type ClaimRow = {
  id: string;
  statement: string;
  predicate: string;
  polarity: string;
  modality: string;
  sensitivity: string;
  assertion_kind: string;
};

type Draft = FusionUnit & {
  assetId: string;
  segmentId: string;
  segmentVersion: number;
  startMs: number | null;
  endMs: number | null;
};

function assertUuid(value: string, name: string): void {
  if (!UUID_RE.test(value)) throw new Error(`${name} must be a uuid`);
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = value ?? fallback;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function asStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function isoDay(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  return /^(\d{4}-\d{2}-\d{2})/.exec(value)?.[1] ?? null;
}

function vectorLiteral(values: number[]): string {
  let out = "[";
  for (let i = 0; i < values.length; i += 1) {
    const n = values[i];
    if (n === undefined || !Number.isFinite(n)) throw new Error("query embedding has a non-finite value");
    if (i) out += ",";
    out += n.toString();
  }
  return `${out}]`;
}

function scopeWhere(scope: TurnScope) {
  return sql`u.workspace_id = ${scope.workspaceId}
    and u.subject_id = ${scope.subjectId}
    and u.snapshot_id = ${scope.snapshotId}
    and u.state = 'ACTIVE'`;
}

function packableKind() {
  return sql`u.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')`;
}

function checkScope(scope: TurnScope): void {
  assertUuid(scope.accountId, "accountId");
  assertUuid(scope.workspaceId, "workspaceId");
  assertUuid(scope.subjectId, "subjectId");
  assertUuid(scope.snapshotId, "snapshotId");
  if (!Number.isSafeInteger(scope.policyEpoch)) throw new Error("policy epoch must be an integer");
  if (!scope.embeddingModelId) throw new Error("embedding model is not active");
}

async function assertActor(tx: Tx, scope: TurnScope): Promise<void> {
  const actor = await sql<{ id: string | null }>`select app.current_account_id() as id`.execute(tx);
  if (actor.rows[0]?.id !== scope.accountId) throw new Error("actor scope mismatch");
  const epoch = await sql<{ lock_subject_epoch: number | string }>`select app.lock_subject_epoch(${scope.subjectId}) as lock_subject_epoch`.execute(tx);
  if (Number(epoch.rows[0]?.lock_subject_epoch) !== scope.policyEpoch) throw new Error("policy epoch mismatch");
}

async function assertModel(tx: Tx, modelId: string, queryEmbedding: number[] | null): Promise<void> {
  const model = await sql<{ dimensions: number; state: string }>`
    select dimensions, state from embedding_models where id = ${modelId}
  `.execute(tx);
  const row = model.rows[0];
  if (!row || row.state !== "ACTIVE") throw new Error("embedding model is not active");
  if (row.dimensions !== EMBEDDING_HALFVEC_DIMS) throw new Error("retrieval index is halfvec(2048)");
  if (queryEmbedding && queryEmbedding.length !== row.dimensions) throw new Error("query embedding dimension mismatch");
}

function ftsQuery(scope: TurnScope, qtext: string, limit: number) {
  return sql<UnitRow>`
    with norm as (
      select app.search_norm(${qtext}) as q
    ),
    or_src as (
      select (
        select string_agg(lexeme, ' | ' order by ord)
        from (
          select tok as lexeme, min(ord) as ord
          from (
            select left(tok, 64) as tok, row_number() over () as ord
            from norm
            cross join lateral regexp_split_to_table(norm.q, '[^[:alnum:]]+') as tok
          ) split
          where char_length(tok) >= 2
          group by tok
          order by min(ord)
          limit 32
        ) terms
      ) as expr
    ),
    q as (
      select
        websearch_to_tsquery('simple', norm.q) as and_q,
        case when or_src.expr is null then null::tsquery else to_tsquery('simple', or_src.expr) end as or_q
      from norm, or_src
    )
    select ${UNIT_COLUMNS}
    from retrieval_units u
    cross join q
    where ${scopeWhere(scope)}
      and ${packableKind()}
      and (
        (q.and_q <> ''::tsquery and u.search_tsv @@ q.and_q)
        or (q.or_q is not null and u.search_tsv @@ q.or_q)
      )
    order by
      case
        when q.and_q <> ''::tsquery and u.search_tsv @@ q.and_q then ts_rank_cd(u.search_tsv, q.and_q)
        else ts_rank_cd(u.search_tsv, q.or_q) * 0.5
      end desc,
      u.id
    limit ${limit}
  `;
}

function trigramQuery(scope: TurnScope, qtext: string, limit: number) {
  return sql<UnitRow>`
    select ${UNIT_COLUMNS}
    from retrieval_units u
    where ${scopeWhere(scope)}
      and ${packableKind()}
      and app.search_norm(${qtext}) <% app.search_norm(u.text)
    order by app.search_norm(${qtext}) <<-> app.search_norm(u.text), u.id
    limit ${limit}
  `;
}

function vectorExactQuery(scope: TurnScope, literal: string, limit: number) {
  return sql<UnitRow>`
    with filtered as materialized (
      select u.id
      from retrieval_units u
      where ${scopeWhere(scope)}
        and ${packableKind()}
    )
    select ${UNIT_COLUMNS}
    from filtered f
    join retrieval_units u on u.id = f.id
    join unit_embeddings e
      on e.unit_id = u.id
     and e.workspace_id = u.workspace_id
     and e.embedding_model_id = ${scope.embeddingModelId}
    order by (e.embedding::halfvec(2048) <=> ${literal}::halfvec(2048)), u.id
    limit ${limit}
  `;
}

function vectorHnswQuery(scope: TurnScope, literal: string, limit: number) {
  // ORDER BY matches the partial HNSW expression in migration 0016.
  // On a small snapshot the planner still starts from retrieval_units_scope and sorts
  // the filtered rows. Iterative scan applies when the planner chooses that HNSW index.
  return sql<UnitRow>`
    select ${UNIT_COLUMNS}
    from unit_embeddings e
    join retrieval_units u
      on u.id = e.unit_id
     and u.workspace_id = e.workspace_id
    where e.embedding_model_id = ${scope.embeddingModelId}
      and ${scopeWhere(scope)}
      and ${packableKind()}
    order by e.embedding::halfvec(2048) <=> ${literal}::halfvec(2048), u.id
    limit ${limit}
  `;
}

async function setTrigramThreshold(tx: Tx, threshold: number): Promise<void> {
  await sql`select set_config('pg_trgm.word_similarity_threshold', ${threshold.toFixed(4)}, true)`.execute(tx);
}

async function setHnsw(tx: Tx, efSearch: number): Promise<void> {
  await sql`select set_config('hnsw.iterative_scan', ${HNSW_ITERATIVE_SCAN}, true)`.execute(tx);
  await sql`select set_config('hnsw.ef_search', ${String(efSearch)}, true)`.execute(tx);
  await sql`select set_config('plan_cache_mode', 'force_custom_plan', true)`.execute(tx);
}

function toFusion(row: UnitRow): FusionUnit | null {
  if (row.unit_kind !== "SEGMENT_WINDOW" && row.unit_kind !== "CLAIM" && row.unit_kind !== "CAPTURE_ANSWER") return null;
  return {
    id: row.id,
    unitKind: row.unit_kind,
    sourceSegmentIds: asStrings(row.source_segment_ids),
    claimIds: asStrings(row.claim_ids),
    text: row.text,
    language: row.language,
    timeFrom: isoDay(row.time_from),
    timeTo: isoDay(row.time_to),
    authoredBySubject: row.authored_by_subject === true,
    score: 0,
    ranks: {},
  };
}

function fusePaths(paths: Array<{ name: PathName; rows: UnitRow[] }>, k: number): { units: FusionUnit[]; ids: Record<PathName, string[]> } {
  const byId = new Map<string, FusionUnit>();
  const ids: Record<PathName, string[]> = { fts: [], trigram: [], vector: [] };
  const ranked: Array<{ name: PathName; ids: string[] }> = [];
  for (const path of paths) {
    const pathIds: string[] = [];
    for (const row of path.rows) {
      const unit = toFusion(row);
      if (!unit) continue;
      pathIds.push(unit.id);
      if (!byId.has(unit.id)) byId.set(unit.id, unit);
    }
    ids[path.name] = pathIds;
    ranked.push({ name: path.name, ids: pathIds });
  }
  const scores = reciprocalRankFusion(ranked, k);
  const units: FusionUnit[] = [];
  for (const [id, score] of scores) {
    const unit = byId.get(id);
    if (!unit) continue;
    units.push({ ...unit, claimIds: [...unit.claimIds], sourceSegmentIds: [...unit.sourceSegmentIds], score: score.score, ranks: score.ranks });
  }
  units.sort(compareScore);
  return { units, ids };
}

async function loadSegments(tx: Tx, scope: TurnScope, ids: string[]): Promise<Map<string, SegmentRow>> {
  const map = new Map<string, SegmentRow>();
  if (ids.length === 0) return map;
  const rows = await sql<SegmentRow>`
    select id, native_text, version, asset_id, authored_by_subject, start_ms, end_ms
    from segments
    where id = any(${ids}::uuid[])
      and workspace_id = ${scope.workspaceId}
      and subject_id = ${scope.subjectId}
      and review_state = 'APPROVED'
  `.execute(tx);
  for (const row of rows.rows) map.set(row.id, row);
  return map;
}

async function attachSegments(tx: Tx, scope: TurnScope, units: FusionUnit[]): Promise<{ drafts: Draft[]; hiddenSegmentDrops: number }> {
  const ids = [...new Set(units.map((unit) => unit.sourceSegmentIds[0]).filter((id): id is string => Boolean(id)))];
  const segments = await loadSegments(tx, scope, ids);
  const drafts: Draft[] = [];
  let hiddenSegmentDrops = 0;
  for (const unit of units) {
    const segmentId = unit.sourceSegmentIds[0];
    const segment = segmentId ? segments.get(segmentId) : undefined;
    if (!segment) {
      hiddenSegmentDrops += 1;
      continue;
    }
    if (!segment.native_text) continue;
    drafts.push({
      ...unit,
      text: segment.native_text,
      assetId: segment.asset_id,
      segmentId: segment.id,
      segmentVersion: segment.version,
      authoredBySubject: segment.authored_by_subject === true,
      startMs: segment.start_ms,
      endMs: segment.end_ms,
    });
  }
  return { drafts, hiddenSegmentDrops };
}

function readMeta(value: unknown): { title: string | null; authorRelation: string | null; precision: DatePrecision } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { title: null, authorRelation: null, precision: "UNKNOWN" };
  }
  const row = value as Record<string, unknown>;
  const title = typeof row.title === "string" && row.title.trim() ? row.title : null;
  const authorRelation = typeof row.authorRelation === "string" && row.authorRelation.trim() ? row.authorRelation : null;
  const raw = row.sourceDatePrecision ?? row.datePrecision;
  const precision = typeof raw === "string" && DATE_PRECISIONS.includes(raw as DatePrecision) ? (raw as DatePrecision) : "UNKNOWN";
  return { title, authorRelation, precision };
}

function asEnum<T extends string>(value: string, allowed: readonly T[]): T | null {
  return allowed.includes(value as T) ? (value as T) : null;
}

async function loadAssets(tx: Tx, scope: TurnScope, ids: string[]): Promise<Map<string, AssetRow>> {
  const map = new Map<string, AssetRow>();
  if (ids.length === 0) return map;
  const rows = await sql<AssetRow>`
    select a.id, a.source_date_text, a.source_date_from, a.source_date_to, v.metadata_json
    from assets a
    left join lateral (
      select metadata_json
      from asset_versions
      where asset_id = a.id and workspace_id = a.workspace_id
      order by version desc
      limit 1
    ) v on true
    where a.id = any(${ids}::uuid[])
      and a.workspace_id = ${scope.workspaceId}
      and a.subject_id = ${scope.subjectId}
      and a.state = 'APPROVED'
  `.execute(tx);
  for (const row of rows.rows) map.set(row.id, row);
  return map;
}

async function loadClaims(tx: Tx, scope: TurnScope, ids: string[]): Promise<{ claims: Map<string, PackedClaim>; segments: Map<string, string[]> }> {
  const claims = new Map<string, PackedClaim>();
  const segments = new Map<string, string[]>();
  if (ids.length === 0) return { claims, segments };
  const rows = await sql<ClaimRow>`
    select id, statement, predicate, polarity, modality, sensitivity, assertion_kind
    from claims
    where id = any(${ids}::uuid[])
      and workspace_id = ${scope.workspaceId}
      and subject_id = ${scope.subjectId}
      and review_state = 'APPROVED'
  `.execute(tx);
  const visible: string[] = [];
  for (const row of rows.rows) {
    const polarity = asEnum(row.polarity, ["POSITIVE", "NEGATIVE"] as const);
    const modality = asEnum(row.modality, ["ASSERTED", "BELIEF", "HEARSAY", "HYPOTHETICAL", "UNKNOWN"] as const);
    const sensitivity = asEnum(row.sensitivity, ["NORMAL", "RESTRICTED", "HIGH_RISK"] as const);
    const assertionKind = asEnum(row.assertion_kind, ASSERTION_KINDS);
    if (!polarity || !modality || !sensitivity || !assertionKind) continue;
    visible.push(row.id);
    claims.set(row.id, {
      claimId: row.id,
      statement: row.statement,
      predicate: row.predicate,
      polarity,
      modality,
      sensitivity,
      assertionKind,
      segmentIds: [],
    });
  }
  if (visible.length === 0) return { claims, segments };
  const evidence = await sql<{ claim_id: string; segment_id: string }>`
    select ce.claim_id, ce.segment_id
    from claim_evidence ce
    join segments s on s.id = ce.segment_id and s.workspace_id = ce.workspace_id
    where ce.claim_id = any(${visible}::uuid[])
      and ce.workspace_id = ${scope.workspaceId}
      and s.subject_id = ${scope.subjectId}
      and s.review_state = 'APPROVED'
  `.execute(tx);
  for (const row of evidence.rows) {
    const list = segments.get(row.claim_id) ?? [];
    list.push(row.segment_id);
    segments.set(row.claim_id, list);
  }
  for (const [id, claim] of claims) {
    const list = segments.get(id) ?? [];
    claim.segmentIds = [...new Set(list)].sort();
  }
  return { claims, segments };
}

async function loadConflicts(tx: Tx, scope: TurnScope, claimIds: string[]): Promise<Array<[string, string]>> {
  if (claimIds.length === 0) return [];
  const rows = await sql<{ low: string; high: string }>`
    select least(a.id, b.id) as low, greatest(a.id, b.id) as high
    from claim_edges e
    join claims a on a.id = e.claim_id and a.workspace_id = e.workspace_id and a.review_state = 'APPROVED'
    join claims b on b.id = e.other_claim_id and b.workspace_id = e.workspace_id and b.review_state = 'APPROVED'
    where e.workspace_id = ${scope.workspaceId}
      and e.type = 'CONTRADICTS'
      and e.review_state = 'APPROVED'
      and a.subject_id = ${scope.subjectId}
      and b.subject_id = ${scope.subjectId}
      and (e.claim_id = any(${claimIds}::uuid[]) or e.other_claim_id = any(${claimIds}::uuid[]))
  `.execute(tx);
  const seen = new Set<string>();
  const pairs: Array<[string, string]> = [];
  for (const row of rows.rows) {
    const key = `${row.low}:${row.high}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push([row.low, row.high]);
  }
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  return pairs;
}

function emptyPack(snapshotId: string): EvidencePack {
  return { snapshotId, units: [], claims: [], conflicts: [], tokenEstimate: 0 };
}

/**
 * Authorized hybrid retrieval. `tx` is the viewer's `withActor` transaction.
 * Candidate SQL applies workspace, subject, snapshot and `state = 'ACTIVE'`.
 * Audience grants are applied by RLS on that same transaction. Rows are not filtered again in TypeScript.
 */
export async function retrieve(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  opts?: RetrieveOptions,
): Promise<EvidencePack> {
  checkScope(scope);
  await assertActor(tx, scope);
  await assertModel(tx, scope.embeddingModelId, queryEmbedding);

  const perPath = clamp(opts?.perPath, PER_PATH_LIMIT, 1, 100);
  const threshold = Math.min(0.9, Math.max(0.05, opts?.trigramThreshold ?? TRIGRAM_THRESHOLD));
  const rrfK = clamp(opts?.rrfK, RRF_K, 1, 1_000);
  const budget = clamp(opts?.tokenBudget, TOKEN_BUDGET, 1, 20_000);
  const packMax = clamp(opts?.packMax, PACK_MAX, 1, 30);
  const diversityCap = clamp(opts?.diversityCap, DIVERSITY_CAP, 1, 20);
  const exactLimit = clamp(opts?.exactVectorLimit, EXACT_VECTOR_LIMIT, 0, 1_000_000);
  const efSearch = clamp(opts?.hnswEfSearch, HNSW_EF_SEARCH, 1, 1_000);
  const qtext = query.normalized || query.raw;

  await setTrigramThreshold(tx, threshold);
  const counted = await sql<{ n: number }>`
    select count(*)::int as n
    from retrieval_units u
    where ${scopeWhere(scope)}
  `.execute(tx);
  const authorizedUnitCount = Number(counted.rows[0]?.n ?? 0);
  const vectorMode = selectVectorMode(authorizedUnitCount, exactLimit, queryEmbedding != null);

  const paths: Array<{ name: PathName; rows: UnitRow[] }> = [];
  if (qtext.trim().length > 0) {
    paths.push({ name: "fts", rows: (await ftsQuery(scope, qtext, perPath).execute(tx)).rows });
  } else {
    paths.push({ name: "fts", rows: [] });
  }
  if (extractOrTerms(qtext).length > 0) {
    paths.push({ name: "trigram", rows: (await trigramQuery(scope, qtext, perPath).execute(tx)).rows });
  } else {
    paths.push({ name: "trigram", rows: [] });
  }
  if (queryEmbedding && vectorMode !== "skipped") {
    const literal = vectorLiteral(queryEmbedding);
    const query = vectorMode === "exact" ? vectorExactQuery(scope, literal, perPath) : vectorHnswQuery(scope, literal, perPath);
    if (vectorMode === "hnsw") await setHnsw(tx, efSearch);
    paths.push({ name: "vector", rows: (await query.execute(tx)).rows });
  } else {
    paths.push({ name: "vector", rows: [] });
  }

  const fused = fusePaths(paths, rrfK);
  const trace: RetrievalTrace = {
    candidates: fused.ids,
    hiddenSegmentDrops: 0,
    vectorMode,
    authorizedUnitCount,
  };
  if (fused.units.length === 0) {
    if (opts?.trace) Object.assign(opts.trace, trace);
    return emptyPack(scope.snapshotId);
  }

  const rescored = rescoreUnits(fused.units, query);
  const collapsed = collapseClaimsIntoWindows(rescored);
  const attached = await attachSegments(tx, scope, collapsed);
  trace.hiddenSegmentDrops = attached.hiddenSegmentDrops;
  const diverse = applyDiversity(attached.drafts, diversityCap);
  const packed = packUnits(diverse, { budget, max: packMax });
  if (opts?.trace) Object.assign(opts.trace, trace);
  if (packed.packed.length === 0) return emptyPack(scope.snapshotId);

  const claimIds = [...new Set(packed.packed.flatMap((unit) => unit.claimIds))];
  const [assets, conflicts, claimLoad] = await Promise.all([
    loadAssets(tx, scope, [...new Set(packed.packed.map((unit) => unit.assetId))]),
    loadConflicts(tx, scope, claimIds),
    loadClaims(tx, scope, claimIds),
  ]);

  const extraIds = [...new Set(conflicts.flat().filter((id) => !claimLoad.claims.has(id)))];
  if (extraIds.length > 0) {
    const extra = await loadClaims(tx, scope, extraIds);
    for (const [id, claim] of extra.claims) claimLoad.claims.set(id, claim);
  }
  const visibleConflicts = conflicts.filter((pair) => claimLoad.claims.has(pair[0]) && claimLoad.claims.has(pair[1]));

  const units: EvidenceUnit[] = packed.packed.map((unit) => {
    const asset = assets.get(unit.assetId);
    const meta = readMeta(asset?.metadata_json);
    let assertionKind: AssertionKind = unit.authoredBySubject ? "SUBJECT_DIRECT" : "THIRD_PARTY";
    for (const claimId of unit.claimIds) {
      const claim = claimLoad.claims.get(claimId);
      if (claim) {
        assertionKind = claim.assertionKind;
        break;
      }
    }
    return {
      unitId: unit.id,
      unitKind: unit.unitKind,
      segmentId: unit.segmentId,
      assetId: unit.assetId,
      segmentVersion: unit.segmentVersion,
      text: unit.text,
      claimIds: unit.claimIds.filter((id) => claimLoad.claims.has(id)),
      assertionKind,
      authoredBySubject: unit.authoredBySubject,
      contributorRelation: meta.authorRelation,
      sourceTitle: meta.title,
      sourceDateText: asset?.source_date_text ?? null,
      timeFrom: unit.timeFrom ?? isoDay(asset?.source_date_from),
      timeTo: unit.timeTo ?? isoDay(asset?.source_date_to),
      timePrecision: meta.precision,
      startMs: unit.startMs,
      endMs: unit.endMs,
      score: unit.score,
      ranks: unit.ranks,
    };
  });

  const orderedClaimIds: string[] = [];
  const seenClaims = new Set<string>();
  for (const unit of units) {
    for (const id of unit.claimIds) {
      if (seenClaims.has(id)) continue;
      seenClaims.add(id);
      orderedClaimIds.push(id);
    }
  }
  for (const id of visibleConflicts.flat()) {
    if (seenClaims.has(id)) continue;
    seenClaims.add(id);
    orderedClaimIds.push(id);
  }
  const claims: PackedClaim[] = [];
  for (const id of orderedClaimIds) {
    const claim = claimLoad.claims.get(id);
    if (claim) claims.push(claim);
  }

  return {
    snapshotId: scope.snapshotId,
    units,
    claims,
    conflicts: visibleConflicts,
    tokenEstimate: packed.packed.reduce((sum, unit) => sum + estimateTokens(unit.text, unit.language), 0),
  };
}

async function planText(tx: Tx, query: ReturnType<typeof ftsQuery>): Promise<string> {
  const result = await sql<{ "QUERY PLAN": string }>`explain (format text) ${query}`.execute(tx);
  return result.rows.map((row) => row["QUERY PLAN"]).join("\n");
}

/** EXPLAIN the retrieval statements on the caller's transaction. Does not return evidence. */
export async function explainRetrieval(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  opts?: RetrieveOptions,
): Promise<RetrievalPlans> {
  checkScope(scope);
  await assertActor(tx, scope);
  await assertModel(tx, scope.embeddingModelId, queryEmbedding);
  const perPath = clamp(opts?.perPath, PER_PATH_LIMIT, 1, 100);
  const threshold = Math.min(0.9, Math.max(0.05, opts?.trigramThreshold ?? TRIGRAM_THRESHOLD));
  const exactLimit = clamp(opts?.exactVectorLimit, EXACT_VECTOR_LIMIT, 0, 1_000_000);
  const efSearch = clamp(opts?.hnswEfSearch, HNSW_EF_SEARCH, 1, 1_000);
  const qtext = query.normalized || query.raw;
  await setTrigramThreshold(tx, threshold);

  const counted = await sql<{ n: number }>`
    select count(*)::int as n from retrieval_units u where ${scopeWhere(scope)}
  `.execute(tx);
  const mode = selectVectorMode(Number(counted.rows[0]?.n ?? 0), exactLimit, queryEmbedding != null);
  const literal = queryEmbedding ? vectorLiteral(queryEmbedding) : null;
  const fts = ftsQuery(scope, qtext, perPath);
  const trigram = trigramQuery(scope, qtext, perPath);
  const exact = literal ? vectorExactQuery(scope, literal, perPath) : null;
  const hnsw = literal ? vectorHnswQuery(scope, literal, perPath) : null;

  const natural = {
    fts: await planText(tx, fts),
    trigram: await planText(tx, trigram),
    vector: mode === "hnsw" && hnsw ? await planText(tx, hnsw) : exact ? await planText(tx, exact) : "",
  };

  await sql`savepoint retrieve_explain`.execute(tx);
  let index = { fts: "", trigram: "", vectorExact: "", vectorHnsw: "" };
  try {
    await sql`select set_config('enable_seqscan', 'off', true)`.execute(tx);
    await setHnsw(tx, efSearch);
    index = {
      fts: await planText(tx, fts),
      trigram: await planText(tx, trigram),
      vectorExact: exact ? await planText(tx, exact) : "",
      vectorHnsw: hnsw ? await planText(tx, hnsw) : "",
    };
  } finally {
    await sql`rollback to savepoint retrieve_explain`.execute(tx);
  }
  return { natural, index };
}
