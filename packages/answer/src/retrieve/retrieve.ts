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
  /** Filled in place when present. One entry per SQL statement `retrieve` sends. */
  timings?: RetrievalTimings;
};

/** Wall time of one statement inside `retrieve`, including the network round trip. */
export type StatementSample = { name: string; ms: number };

export type RetrievalTimings = { statements: StatementSample[] };

export type RetrievalPlans = {
  /** Planner choice for the single candidate statement. */
  natural: string;
  /** Same statement with sequential scans disabled. */
  index: string;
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
  assertModelId(scope.embeddingModelId);
}

const MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,80}$/;
const PATHS: readonly PathName[] = ["fts", "trigram", "vector"];

type CandidateRow = UnitRow & { path_name: string; rank: number | string };

type Knobs = {
  perPath: number;
  threshold: number;
  rrfK: number;
  budget: number;
  packMax: number;
  diversityCap: number;
  exactLimit: number;
  efSearch: number;
};

type ContextRow = {
  actor: string | null;
  epoch: number | string;
  dims: number | null;
  n: number;
};

type ConflictJson = {
  low: string;
  high: string;
  a_id: string;
  a_statement: string;
  a_predicate: string;
  a_polarity: string;
  a_modality: string;
  a_sensitivity: string;
  a_kind: string;
  b_id: string;
  b_statement: string;
  b_predicate: string;
  b_polarity: string;
  b_modality: string;
  b_sensitivity: string;
  b_kind: string;
};

type Hydration = {
  segments: Map<string, SegmentRow>;
  assets: Map<string, AssetRow>;
  claims: Map<string, PackedClaim>;
  conflicts: Array<[string, string]>;
};

function readKnobs(opts?: RetrieveOptions): Knobs {
  return {
    perPath: clamp(opts?.perPath, PER_PATH_LIMIT, 1, 100),
    threshold: Math.min(0.9, Math.max(0.05, opts?.trigramThreshold ?? TRIGRAM_THRESHOLD)),
    rrfK: clamp(opts?.rrfK, RRF_K, 1, 1_000),
    budget: clamp(opts?.tokenBudget, TOKEN_BUDGET, 1, 20_000),
    packMax: clamp(opts?.packMax, PACK_MAX, 1, 30),
    diversityCap: clamp(opts?.diversityCap, DIVERSITY_CAP, 1, 20),
    exactLimit: clamp(opts?.exactVectorLimit, EXACT_VECTOR_LIMIT, 0, 1_000_000),
    efSearch: clamp(opts?.hnswEfSearch, HNSW_EF_SEARCH, 1, 1_000),
  };
}

function assertModelId(id: string): void {
  if (!MODEL_ID_RE.test(id)) throw new Error("embedding model is not active");
}

function modelLiteral(id: string) {
  assertModelId(id);
  return sql.raw(`'${id}'`);
}

function pathLiteral(path: PathName) {
  if (!PATHS.includes(path)) throw new Error("unknown retrieval path");
  return sql.raw(`'${path}'`);
}

async function step<T>(timings: RetrievalTimings | undefined, name: string, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await run();
  } finally {
    timings?.statements.push({ name, ms: performance.now() - started });
  }
}

/**
 * One round trip. Sets trigram and HNSW for the next statement, then checks the actor, the epoch,
 * the model width, and the authorized unit count. `set_config` here does not affect this statement's plan.
 */
async function loadContext(tx: Tx, scope: TurnScope, knobs: Knobs): Promise<ContextRow> {
  const result = await sql<ContextRow>`
    select
      set_config('pg_trgm.word_similarity_threshold', ${knobs.threshold.toFixed(4)}, true) as trgm,
      set_config('hnsw.iterative_scan', ${HNSW_ITERATIVE_SCAN}, true) as hnsw_scan,
      set_config('hnsw.ef_search', ${String(knobs.efSearch)}, true) as hnsw_ef,
      app.current_account_id() as actor,
      app.lock_subject_epoch(${scope.subjectId}) as epoch,
      (select dimensions from embedding_models where id = ${scope.embeddingModelId} and state = 'ACTIVE') as dims,
      (select count(*)::int from retrieval_units u where ${scopeWhere(scope)}) as n
  `.execute(tx);
  const row = result.rows[0];
  if (!row || row.actor !== scope.accountId) throw new Error("actor scope mismatch");
  if (Number(row.epoch) !== scope.policyEpoch) throw new Error("policy epoch mismatch");
  if (row.dims == null) throw new Error("embedding model is not active");
  if (Number(row.dims) !== EMBEDDING_HALFVEC_DIMS) throw new Error("retrieval index is halfvec(2048)");
  return row;
}

function blankArm(path: PathName) {
  return sql`
    select
      u.id, u.unit_kind, u.source_segment_ids, u.claim_ids, u.text, u.language, u.time_from, u.time_to, u.authored_by_subject,
      ${pathLiteral(path)}::text as path_name,
      1::int as rank
    from retrieval_units u
    where false
  `;
}

function ftsArm(limit: number) {
  return sql`
    select
      id, unit_kind, source_segment_ids, claim_ids, text, language, time_from, time_to, authored_by_subject,
      'fts'::text as path_name,
      row_number() over (order by rank_score desc, id)::int as rank
    from (
      select
        u.id, u.unit_kind, u.source_segment_ids, u.claim_ids, u.text, u.language, u.time_from, u.time_to, u.authored_by_subject,
        case
          when q.and_q <> ''::tsquery and u.search_tsv @@ q.and_q then ts_rank_cd(u.search_tsv, q.and_q)
          else ts_rank_cd(u.search_tsv, q.or_q) * 0.5
        end as rank_score
      from authorized u
      cross join q
      where q.or_q is not null
        and u.search_tsv @@ q.or_q
      order by rank_score desc, u.id
      limit ${limit}
    ) ranked
  `;
}

function trigramArm(qtext: string, limit: number) {
  return sql`
    select
      id, unit_kind, source_segment_ids, claim_ids, text, language, time_from, time_to, authored_by_subject,
      'trigram'::text as path_name,
      row_number() over (order by dist, id)::int as rank
    from (
      select
        u.id, u.unit_kind, u.source_segment_ids, u.claim_ids, u.text, u.language, u.time_from, u.time_to, u.authored_by_subject,
        (app.search_norm(${qtext}) <<-> app.search_norm(u.text)) as dist
      from authorized u
      where app.search_norm(${qtext}) <% app.search_norm(u.text)
      order by app.search_norm(${qtext}) <<-> app.search_norm(u.text), u.id
      limit ${limit}
    ) ranked
  `;
}

function vectorExactArm(scope: TurnScope, literal: string, limit: number) {
  return sql`
    select
      id, unit_kind, source_segment_ids, claim_ids, text, language, time_from, time_to, authored_by_subject,
      'vector'::text as path_name,
      row_number() over (order by dist, id)::int as rank
    from (
      select
        u.id, u.unit_kind, u.source_segment_ids, u.claim_ids, u.text, u.language, u.time_from, u.time_to, u.authored_by_subject,
        (e.embedding::halfvec(2048) <=> ${literal}::halfvec(2048)) as dist
      from authorized u
      join unit_embeddings e
        on e.unit_id = u.id
       and e.workspace_id = u.workspace_id
       and e.embedding_model_id = ${modelLiteral(scope.embeddingModelId)}
      order by dist, u.id
      limit ${limit}
    ) ranked
  `;
}

function vectorHnswArm(scope: TurnScope, literal: string, limit: number) {
  // ORDER BY matches the partial HNSW expression in migration 0016.
  // Iterative scan is set on the previous statement. It applies when the planner chooses that index.
  return sql`
    select
      id, unit_kind, source_segment_ids, claim_ids, text, language, time_from, time_to, authored_by_subject,
      'vector'::text as path_name,
      row_number() over (order by dist, id)::int as rank
    from (
      select
        u.id, u.unit_kind, u.source_segment_ids, u.claim_ids, u.text, u.language, u.time_from, u.time_to, u.authored_by_subject,
        (e.embedding::halfvec(2048) <=> ${literal}::halfvec(2048)) as dist
      from unit_embeddings e
      join retrieval_units u
        on u.id = e.unit_id
       and u.workspace_id = e.workspace_id
      where e.embedding_model_id = ${modelLiteral(scope.embeddingModelId)}
        and ${scopeWhere(scope)}
        and ${packableKind()}
      order by e.embedding::halfvec(2048) <=> ${literal}::halfvec(2048), u.id
      limit ${limit}
    ) ranked
  `;
}

function candidateQuery(
  scope: TurnScope,
  qtext: string,
  literal: string | null,
  limit: number,
  vectorMode: "exact" | "hnsw" | "skipped",
  runFts: boolean,
  runTrigram: boolean,
) {
  const fts = runFts ? ftsArm(limit) : blankArm("fts");
  const trgm = runTrigram ? trigramArm(qtext, limit) : blankArm("trigram");
  const vec =
    literal && vectorMode === "exact"
      ? vectorExactArm(scope, literal, limit)
      : literal && vectorMode === "hnsw"
        ? vectorHnswArm(scope, literal, limit)
        : blankArm("vector");
  return sql<CandidateRow>`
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
    ),
    authorized as materialized (
      select
        u.id, u.unit_kind, u.source_segment_ids, u.claim_ids, u.text, u.language,
        u.time_from, u.time_to, u.authored_by_subject, u.search_tsv, u.workspace_id
      from retrieval_units u
      where ${scopeWhere(scope)}
        and ${packableKind()}
    ),
    fts as (${fts}),
    trgm as (${trgm}),
    vec as (${vec})
    select id, unit_kind, source_segment_ids, claim_ids, text, language, time_from, time_to, authored_by_subject, path_name, rank
    from fts
    union all
    select id, unit_kind, source_segment_ids, claim_ids, text, language, time_from, time_to, authored_by_subject, path_name, rank
    from trgm
    union all
    select id, unit_kind, source_segment_ids, claim_ids, text, language, time_from, time_to, authored_by_subject, path_name, rank
    from vec
  `;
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

function fuseCandidates(rows: CandidateRow[], k: number): { units: FusionUnit[]; ids: Record<PathName, string[]> } {
  const buckets: Record<PathName, UnitRow[]> = { fts: [], trigram: [], vector: [] };
  const seen: Record<PathName, Set<string>> = { fts: new Set(), trigram: new Set(), vector: new Set() };
  const ordered = [...rows].sort((a, b) => Number(a.rank) - Number(b.rank) || a.id.localeCompare(b.id));
  for (const row of ordered) {
    if (row.path_name !== "fts" && row.path_name !== "trigram" && row.path_name !== "vector") continue;
    if (seen[row.path_name].has(row.id)) continue;
    seen[row.path_name].add(row.id);
    buckets[row.path_name].push(row);
  }
  return fusePaths(
    PATHS.map((name) => ({ name, rows: buckets[name] })),
    k,
  );
}

function attachSegments(units: FusionUnit[], segments: Map<string, SegmentRow>): { drafts: Draft[]; hiddenSegmentDrops: number } {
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
      segmentVersion: Number(segment.version),
      authoredBySubject: segment.authored_by_subject === true,
      startMs: segment.start_ms == null ? null : Number(segment.start_ms),
      endMs: segment.end_ms == null ? null : Number(segment.end_ms),
    });
  }
  return { drafts, hiddenSegmentDrops };
}

function asJson<T>(value: unknown): T {
  if (typeof value === "string") return JSON.parse(value) as T;
  return value as T;
}

function claimFrom(row: ClaimRow): PackedClaim | null {
  const polarity = asEnum(row.polarity, ["POSITIVE", "NEGATIVE"] as const);
  const modality = asEnum(row.modality, ["ASSERTED", "BELIEF", "HEARSAY", "HYPOTHETICAL", "UNKNOWN"] as const);
  const sensitivity = asEnum(row.sensitivity, ["NORMAL", "RESTRICTED", "HIGH_RISK"] as const);
  const assertionKind = asEnum(row.assertion_kind, ASSERTION_KINDS);
  if (!polarity || !modality || !sensitivity || !assertionKind) return null;
  return {
    claimId: row.id,
    statement: row.statement,
    predicate: row.predicate,
    polarity,
    modality,
    sensitivity,
    assertionKind,
    segmentIds: [],
  };
}

function sideClaim(row: ConflictJson, side: "a" | "b"): ClaimRow {
  if (side === "a") {
    return {
      id: row.a_id,
      statement: row.a_statement,
      predicate: row.a_predicate,
      polarity: row.a_polarity,
      modality: row.a_modality,
      sensitivity: row.a_sensitivity,
      assertion_kind: row.a_kind,
    };
  }
  return {
    id: row.b_id,
    statement: row.b_statement,
    predicate: row.b_predicate,
    polarity: row.b_polarity,
    modality: row.b_modality,
    sensitivity: row.b_sensitivity,
    assertion_kind: row.b_kind,
  };
}

/** Segments, assets, claims, evidence and visible conflicts. One statement. RLS applies to every join. */
async function loadHydration(tx: Tx, scope: TurnScope, segmentIds: string[], claimIds: string[]): Promise<Hydration> {
  const claimFilter =
    claimIds.length > 0
      ? sql`(e.claim_id = any(${claimIds}::uuid[]) or e.other_claim_id = any(${claimIds}::uuid[]))`
      : sql`false`;
  const claimRowFilter = claimIds.length > 0 ? sql`id = any(${claimIds}::uuid[])` : sql`false`;
  const result = await sql<{ payload: unknown }>`
    with segs as (
      select id, native_text, version, asset_id, authored_by_subject, start_ms, end_ms
      from segments
      where id = any(${segmentIds}::uuid[])
        and workspace_id = ${scope.workspaceId}
        and subject_id = ${scope.subjectId}
        and review_state = 'APPROVED'
    ),
    asset_rows as (
      select a.id, a.source_date_text, a.source_date_from, a.source_date_to, v.metadata_json
      from assets a
      left join lateral (
        select metadata_json
        from asset_versions
        where asset_id = a.id and workspace_id = a.workspace_id
        order by version desc
        limit 1
      ) v on true
      where a.id in (select asset_id from segs)
        and a.workspace_id = ${scope.workspaceId}
        and a.subject_id = ${scope.subjectId}
        and a.state = 'APPROVED'
    ),
    claim_rows as (
      select id, statement, predicate, polarity, modality, sensitivity, assertion_kind
      from claims
      where ${claimRowFilter}
        and workspace_id = ${scope.workspaceId}
        and subject_id = ${scope.subjectId}
        and review_state = 'APPROVED'
    ),
    conflicts as (
      select
        least(a.id, b.id) as low,
        greatest(a.id, b.id) as high,
        a.id as a_id,
        a.statement as a_statement,
        a.predicate as a_predicate,
        a.polarity as a_polarity,
        a.modality as a_modality,
        a.sensitivity as a_sensitivity,
        a.assertion_kind as a_kind,
        b.id as b_id,
        b.statement as b_statement,
        b.predicate as b_predicate,
        b.polarity as b_polarity,
        b.modality as b_modality,
        b.sensitivity as b_sensitivity,
        b.assertion_kind as b_kind
      from claim_edges e
      join claims a on a.id = e.claim_id and a.workspace_id = e.workspace_id and a.review_state = 'APPROVED'
      join claims b on b.id = e.other_claim_id and b.workspace_id = e.workspace_id and b.review_state = 'APPROVED'
      where e.workspace_id = ${scope.workspaceId}
        and e.type = 'CONTRADICTS'
        and e.review_state = 'APPROVED'
        and a.subject_id = ${scope.subjectId}
        and b.subject_id = ${scope.subjectId}
        and ${claimFilter}
    ),
    evidence as (
      select ce.claim_id, ce.segment_id
      from claim_evidence ce
      join segments s on s.id = ce.segment_id and s.workspace_id = ce.workspace_id
      where ce.workspace_id = ${scope.workspaceId}
        and s.subject_id = ${scope.subjectId}
        and s.review_state = 'APPROVED'
        and (
          ce.claim_id in (select id from claim_rows)
          or ce.claim_id in (select a_id from conflicts)
          or ce.claim_id in (select b_id from conflicts)
        )
    )
    select json_build_object(
      'segments', coalesce((select json_agg(row_to_json(segs)) from segs), '[]'::json),
      'assets', coalesce((select json_agg(row_to_json(asset_rows)) from asset_rows), '[]'::json),
      'claims', coalesce((select json_agg(row_to_json(claim_rows)) from claim_rows), '[]'::json),
      'evidence', coalesce((select json_agg(row_to_json(evidence)) from evidence), '[]'::json),
      'conflicts', coalesce((select json_agg(row_to_json(conflicts)) from conflicts), '[]'::json)
    ) as payload
  `.execute(tx);

  const payload = asJson<{
    segments: SegmentRow[];
    assets: AssetRow[];
    claims: ClaimRow[];
    evidence: Array<{ claim_id: string; segment_id: string }>;
    conflicts: ConflictJson[];
  }>(result.rows[0]?.payload ?? {});

  const segments = new Map<string, SegmentRow>();
  for (const row of payload.segments ?? []) segments.set(row.id, row);
  const assets = new Map<string, AssetRow>();
  for (const row of payload.assets ?? []) assets.set(row.id, row);
  const claims = new Map<string, PackedClaim>();
  for (const row of payload.claims ?? []) {
    const claim = claimFrom(row);
    if (claim) claims.set(claim.claimId, claim);
  }
  const conflicts: Array<[string, string]> = [];
  const seenPairs = new Set<string>();
  for (const row of payload.conflicts ?? []) {
    for (const side of ["a", "b"] as const) {
      const claim = claimFrom(sideClaim(row, side));
      if (claim && !claims.has(claim.claimId)) claims.set(claim.claimId, claim);
    }
    const key = `${row.low}:${row.high}`;
    if (seenPairs.has(key)) continue;
    if (!claims.has(row.low) || !claims.has(row.high)) continue;
    seenPairs.add(key);
    conflicts.push([row.low, row.high]);
  }
  conflicts.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const evidence = new Map<string, string[]>();
  for (const row of payload.evidence ?? []) {
    const list = evidence.get(row.claim_id) ?? [];
    list.push(row.segment_id);
    evidence.set(row.claim_id, list);
  }
  for (const [id, claim] of claims) claim.segmentIds = [...new Set(evidence.get(id) ?? [])].sort();
  return { segments, assets, claims, conflicts };
}

function emptyPack(snapshotId: string): EvidencePack {
  return { snapshotId, units: [], claims: [], conflicts: [], tokenEstimate: 0 };
}

function packEvidence(scope: TurnScope, packed: Draft[], hydration: Hydration): EvidencePack {
  const packedClaimIds = new Set(packed.flatMap((unit) => unit.claimIds));
  const conflicts = hydration.conflicts.filter((pair) => packedClaimIds.has(pair[0]) || packedClaimIds.has(pair[1]));
  const units: EvidenceUnit[] = packed.map((unit) => {
    const asset = hydration.assets.get(unit.assetId);
    const meta = readMeta(asset?.metadata_json);
    let assertionKind: AssertionKind = unit.authoredBySubject ? "SUBJECT_DIRECT" : "THIRD_PARTY";
    for (const claimId of unit.claimIds) {
      const claim = hydration.claims.get(claimId);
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
      claimIds: unit.claimIds.filter((id) => hydration.claims.has(id)),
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
  for (const id of conflicts.flat()) {
    if (seenClaims.has(id)) continue;
    seenClaims.add(id);
    orderedClaimIds.push(id);
  }
  const claims: PackedClaim[] = [];
  for (const id of orderedClaimIds) {
    const claim = hydration.claims.get(id);
    if (claim) claims.push(claim);
  }
  return {
    snapshotId: scope.snapshotId,
    units,
    claims,
    conflicts,
    tokenEstimate: packed.reduce((sum, unit) => sum + estimateTokens(unit.text, unit.language), 0),
  };
}

type Prepared = {
  vectorMode: "exact" | "hnsw" | "skipped";
  authorizedUnitCount: number;
  query: ReturnType<typeof candidateQuery>;
};

async function prepare(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  knobs: Knobs,
): Promise<Prepared> {
  const ctx = await loadContext(tx, scope, knobs);
  if (queryEmbedding && queryEmbedding.length !== Number(ctx.dims)) throw new Error("query embedding dimension mismatch");
  const authorizedUnitCount = Number(ctx.n ?? 0);
  const vectorMode = selectVectorMode(authorizedUnitCount, knobs.exactLimit, queryEmbedding != null);
  const qtext = query.normalized || query.raw;
  const literal = queryEmbedding && vectorMode !== "skipped" ? vectorLiteral(queryEmbedding) : null;
  return {
    vectorMode,
    authorizedUnitCount,
    query: candidateQuery(scope, qtext, literal, knobs.perPath, vectorMode, qtext.trim().length > 0, extractOrTerms(qtext).length > 0),
  };
}

/**
 * Authorized hybrid retrieval. `tx` is the viewer's `withActor` transaction.
 * Three statements at most: context, one candidate union, one hydration.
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
  const knobs = readKnobs(opts);
  const timings = opts?.timings;
  const prepared = await step(timings, "context", () => prepare(tx, scope, query, queryEmbedding, knobs));

  const rows = await step(timings, "candidates", () => prepared.query.execute(tx));
  const fused = fuseCandidates(rows.rows, knobs.rrfK);
  const trace: RetrievalTrace = {
    candidates: fused.ids,
    hiddenSegmentDrops: 0,
    vectorMode: prepared.vectorMode,
    authorizedUnitCount: prepared.authorizedUnitCount,
  };
  if (fused.units.length === 0) {
    if (opts?.trace) Object.assign(opts.trace, trace);
    return emptyPack(scope.snapshotId);
  }

  const collapsed = collapseClaimsIntoWindows(rescoreUnits(fused.units, query));
  const segmentIds = [...new Set(collapsed.map((unit) => unit.sourceSegmentIds[0]).filter((id): id is string => Boolean(id)))];
  if (segmentIds.length === 0) {
    trace.hiddenSegmentDrops = collapsed.length;
    if (opts?.trace) Object.assign(opts.trace, trace);
    return emptyPack(scope.snapshotId);
  }

  const claimIds = [...new Set(collapsed.flatMap((unit) => unit.claimIds))];
  const hydration = await step(timings, "hydration", () => loadHydration(tx, scope, segmentIds, claimIds));
  const attached = attachSegments(collapsed, hydration.segments);
  trace.hiddenSegmentDrops = attached.hiddenSegmentDrops;
  if (opts?.trace) Object.assign(opts.trace, trace);
  const diverse = applyDiversity(attached.drafts, knobs.diversityCap);
  const packed = packUnits(diverse, { budget: knobs.budget, max: knobs.packMax });
  if (packed.packed.length === 0) return emptyPack(scope.snapshotId);
  return packEvidence(scope, packed.packed, hydration);
}

async function planText(tx: Tx, query: ReturnType<typeof candidateQuery>, analyze: boolean): Promise<string> {
  const result = analyze
    ? await sql<{ "QUERY PLAN": string }>`explain (analyze, buffers, format text) ${query}`.execute(tx)
    : await sql<{ "QUERY PLAN": string }>`explain (format text) ${query}`.execute(tx);
  return result.rows.map((row) => row["QUERY PLAN"]).join("\n");
}

/** EXPLAIN the candidate statement on the caller's transaction. Does not return evidence. */
export async function explainRetrieval(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  opts?: RetrieveOptions,
): Promise<RetrievalPlans> {
  checkScope(scope);
  const prepared = await prepare(tx, scope, query, queryEmbedding, readKnobs(opts));
  const natural = await planText(tx, prepared.query, false);
  await sql`savepoint retrieve_explain`.execute(tx);
  let index = "";
  try {
    await sql`select set_config('enable_seqscan', 'off', true)`.execute(tx);
    index = await planText(tx, prepared.query, false);
  } finally {
    await sql`rollback to savepoint retrieve_explain`.execute(tx);
  }
  return { natural, index };
}

/** EXPLAIN ANALYZE the candidate statement. Server time only. Does not return evidence. */
export async function analyzeCandidate(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  opts?: RetrieveOptions,
): Promise<string> {
  checkScope(scope);
  const prepared = await prepare(tx, scope, query, queryEmbedding, readKnobs(opts));
  return planText(tx, prepared.query, true);
}
