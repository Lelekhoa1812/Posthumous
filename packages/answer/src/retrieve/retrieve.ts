import { SessionUnavailable } from "@posthumous/runtime";
import { hasContextHeaderColumns, sql, type Tx } from "@posthumous/db";
import type { AssertionKind, DatePrecision } from "@posthumous/contracts";
import {
  DIVERSITY_CAP,
  EMBEDDING_HALFVEC_DIMS,
  PACK_MAX,
  PER_PATH_LIMIT,
  PER_PATH_LIMIT_HNSW,
  RRF_K,
  TOKEN_BUDGET,
  TRIGRAM_THRESHOLD,
} from "./constants";
import { expandAliases, textHasPhrase, type ApprovedAlias } from "./aliases";
import type { RestrictedQuote } from "@posthumous/memory";
import { attachSegments, leadFirst, type Draft, type SegmentRow } from "./segments";
import { fold } from "../text";
import type { PriorTurn } from "../context";
import {
  applyDiversity,
  buildContextRewrites,
  channelLeadersFor,
  collapseClaimsIntoWindows,
  compactPathRanks,
  effectiveDiversityCap,
  fuseMultiRewrite,
  reserveChannelLeaders,
  compareScore,
  estimateTokens,
  insertContradictionSiblings,
  kinshipToneTokens,
  packUnits,
  reciprocalRankFusion,
  rescoreUnits,
  selectVectorMode,
  toneCollisionOnly,
  type FusionUnit,
  type PathName,
  type RewritePaths,
} from "./fusion";
import { lexicalText } from "./terms";
import { hopElapsedCap, hopNames, hopQueryText, isTwoPartQuestion, mergeHop } from "./second-hop";
import { extractQuery } from "../query";
import type { EvidencePack, EvidenceUnit, Locale, PackedClaim, RetrievalQuery, TurnScope } from "../types";

const DATE_PRECISIONS: readonly DatePrecision[] = ["UNKNOWN", "DECADE", "YEAR", "MONTH", "DAY"];
const ASSERTION_KINDS: readonly AssertionKind[] = ["SUBJECT_DIRECT", "THIRD_PARTY", "DOCUMENTED", "INFERRED"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RetrievalTrace = {
  candidates: { fts: string[]; trigram: string[]; vector: string[] };
  /** Source segments dropped because the viewer cannot read them. Ids and text are not logged. */
  hiddenSegmentDrops: number;
  vectorMode: "exact" | "hnsw" | "skipped";
  authorizedUnitCount: number;
  /** Second hop (counts only): names that started it and units it appended. Absent when no hop ran. */
  secondHop?: { names: number; added: number };
};

/** An additional query formulation fused into the turn via multi-rewrite RRF (G1). */
export type RetrievalRewrite = {
  query: RetrievalQuery;
  embedding: number[] | null;
  /** Optional RRF weight for this rewrite (default 1). */
  weight?: number;
};

export type RetrieveOptions = {
  perPath?: number;
  trigramThreshold?: number;
  rrfK?: number;
  tokenBudget?: number;
  packMax?: number;
  diversityCap?: number;
  /** Additional query rewrites fused via multi-rewrite RRF (G1). */
  rewrites?: readonly RetrievalRewrite[];
  /** Conversation history used to trigger automatic context-dependent multi-rewrite lexical fusion. */
  history?: readonly PriorTurn[];
  /** Listener locale paired with `history` for context-dependence detection. */
  locale?: Locale;
  /** Segment IDs already spoken in earlier turns of this session; softly penalised (0.55×) for multi-turn diversity. */
  priorSegmentIds?: readonly string[];
  /** Filled in place when present. Candidate ids are per path, before fusion. */
  trace?: RetrievalTrace;
  /** Filled in place when present. One entry per SQL statement `retrieve` sends. */
  timings?: RetrievalTimings;
  /** Set false to skip the code-run second hop. RETRIEVE_SECOND_HOP=off turns it off everywhere. */
  secondHop?: boolean;
  /** Turn retrieve deadline. The hop uses this budget when it is set, so an eval allowance can still hop. */
  retrieveBudgetMs?: number;
};

/** Soft diversity multiplier applied to units whose segments were already spoken in earlier turns of the same session. */
export const PRIOR_SEGMENT_DIVERSITY_PENALTY = 0.55;

/**
 * Applies a soft 0.55× diversity penalty to units overlapping previously spoken segments in multi-turn sessions.
 * Single-turn calls pass an empty/absent list and return `units` untouched.
 */
export function applyPriorSegmentPenalty<T extends FusionUnit>(units: T[], priorSegmentIds?: readonly string[]): T[] {
  if (!priorSegmentIds || priorSegmentIds.length === 0) return units;
  const prior = new Set(priorSegmentIds);
  let changed = false;
  const adjusted = units.map((unit) => {
    if (unit.sourceSegmentIds.some((id) => prior.has(id))) {
      changed = true;
      return { ...unit, score: unit.score * PRIOR_SEGMENT_DIVERSITY_PENALTY };
    }
    return unit;
  });
  if (!changed) return units;
  adjusted.sort(compareScore);
  return adjusted;
}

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
  context_header?: string | null;
  language: string | null;
  time_from: Date | string | null;
  time_to: Date | string | null;
  authored_by_subject: boolean;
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

type HitRow = { unit_id: string; path_name: string; score: number | string };

type Knobs = {
  perPath: number;
  threshold: number;
  rrfK: number;
  budget: number;
  packMax: number;
  diversityCap: number;
  diversityCapOverride?: number;
};

type ContextRow = {
  actor: string | null;
  epoch: number | string;
  dims: number | null;
  n: number;
  asset_count: number | string | null;
  aliases: unknown;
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
  units: Map<string, UnitRow>;
  segments: Map<string, SegmentRow>;
  assets: Map<string, AssetRow>;
  claims: Map<string, PackedClaim>;
  conflicts: Array<[string, string]>;
  /** Quotes of RESTRICTED claims per segment: their sentences are cut before the text reaches a pack. */
  restricted: Map<string, RestrictedQuote[]>;
};

function readKnobs(opts?: RetrieveOptions): Knobs {
  const diversityCapOverride = opts?.diversityCap != null ? clamp(opts.diversityCap, DIVERSITY_CAP, 1, 20) : undefined;
  return {
    perPath: clamp(opts?.perPath, PER_PATH_LIMIT, 1, 100),
    threshold: Math.min(0.9, Math.max(0.05, opts?.trigramThreshold ?? TRIGRAM_THRESHOLD)),
    rrfK: clamp(opts?.rrfK, RRF_K, 1, 1_000),
    budget: clamp(opts?.tokenBudget, TOKEN_BUDGET, 1, 20_000),
    packMax: clamp(opts?.packMax, PACK_MAX, 1, 30),
    diversityCap: diversityCapOverride ?? DIVERSITY_CAP,
    ...(diversityCapOverride != null ? { diversityCapOverride } : {}),
  };
}

function assertModelId(id: string): void {
  if (!MODEL_ID_RE.test(id)) throw new Error("embedding model is not active");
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
 * One round trip. Checks the actor, the epoch, the model width, and the authorized unit count.
 * HNSW and trigram settings for the candidate call live on `app.retrieve_candidates` and restore on exit.
 */
async function loadContext(tx: Tx, scope: TurnScope, knobs: Knobs): Promise<ContextRow> {
  const result = await sql<ContextRow>`
    select
      set_config('pg_trgm.word_similarity_threshold', ${knobs.threshold.toFixed(4)}, true) as trgm,
      app.current_account_id() as actor,
      app.lock_subject_epoch(${scope.subjectId}) as epoch,
      (select dimensions from embedding_models where id = ${scope.embeddingModelId} and state = 'ACTIVE') as dims,
      (select count(*)::int from retrieval_units u where ${scopeWhere(scope)}) as n,
      (
        select count(*)::int from (
          select distinct s.asset_id
          from retrieval_units u
          join segments s on s.id = u.source_segment_ids[1] and s.workspace_id = u.workspace_id
          where ${scopeWhere(scope)}
          limit 13
        ) assets
      ) as asset_count,
      (
        select coalesce(json_agg(json_build_object('entity_id', e.id, 'label', e.label, 'alias', a.alias)), '[]'::json)
        from entity_aliases a
        join person_entities e on e.id = a.entity_id and e.workspace_id = a.workspace_id
        where a.workspace_id = ${scope.workspaceId}::uuid
          and e.subject_id = ${scope.subjectId}::uuid
          and a.state = 'APPROVED'
      ) as aliases
  `.execute(tx);
  const row = result.rows[0];
  if (!row || row.actor !== scope.accountId) throw new Error("actor scope mismatch");
  // The policy changed since the session opened: the session is stale, so the caller reopens it (talk maps this to session_unavailable).
  if (Number(row.epoch) !== scope.policyEpoch) throw new SessionUnavailable("policy epoch mismatch");
  if (row.dims == null) throw new Error("embedding model is not active");
  if (Number(row.dims) !== EMBEDDING_HALFVEC_DIMS) throw new Error("retrieval index is halfvec(2048)");
  return row;
}

/** One call. The function returns ids and scores. It does not return unit text. */
function candidateCall(scope: TurnScope, qtext: string, literal: string | null, limit: number) {
  return sql<HitRow>`
    select unit_id, path_name, score
    from app.retrieve_candidates(
      ${scope.workspaceId}::uuid,
      ${scope.subjectId}::uuid,
      ${scope.snapshotId}::uuid,
      ${scope.embeddingModelId},
      ${qtext},
      ${literal},
      ${limit}
    )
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
    contextHeader: row.context_header ?? null,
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

function groupHits(hits: HitRow[], units: Map<string, UnitRow>): Record<PathName, UnitRow[]> {
  const grouped: Record<PathName, HitRow[]> = { fts: [], trigram: [], vector: [] };
  for (const hit of hits) {
    if (hit.path_name !== "fts" && hit.path_name !== "trigram" && hit.path_name !== "vector") continue;
    if (!units.has(hit.unit_id)) continue;
    grouped[hit.path_name].push(hit);
  }
  const buckets: Record<PathName, UnitRow[]> = { fts: [], trigram: [], vector: [] };
  for (const name of PATHS) {
    const seen = new Set<string>();
    const sorted = [...grouped[name]].sort((a, b) => {
      const diff = name === "fts" ? Number(b.score) - Number(a.score) : Number(a.score) - Number(b.score);
      if (Number.isFinite(diff) && diff !== 0) return diff;
      return a.unit_id.localeCompare(b.unit_id);
    });
    const rows: UnitRow[] = [];
    for (const hit of sorted) {
      if (seen.has(hit.unit_id)) continue;
      const unit = units.get(hit.unit_id);
      if (!unit) continue;
      seen.add(hit.unit_id);
      rows.push(unit);
    }
    buckets[name] = rows;
  }
  return buckets;
}

function fuseHits(hits: HitRow[], units: Map<string, UnitRow>, k: number): { units: FusionUnit[]; ids: Record<PathName, string[]> } {
  const buckets = groupHits(hits, units);
  return fusePaths(
    PATHS.map((name) => ({ name, rows: buckets[name] })),
    k,
  );
}

function fuseHitGroups(
  hitGroups: Array<{ hits: HitRow[]; weight?: number }>,
  units: Map<string, UnitRow>,
  k: number,
): { units: FusionUnit[]; ids: Record<PathName, string[]> } {
  if (hitGroups.length === 1) return fuseHits(hitGroups[0]!.hits, units, k);
  const byId = new Map<string, FusionUnit>();
  const ids: Record<PathName, string[]> = { fts: [], trigram: [], vector: [] };
  const seenPerPath: Record<PathName, Set<string>> = { fts: new Set(), trigram: new Set(), vector: new Set() };
  const rewrites: RewritePaths[] = [];
  for (const group of hitGroups) {
    const buckets = groupHits(group.hits, units);
    const paths: Array<{ name: PathName; ids: string[] }> = [];
    for (const name of PATHS) {
      const pathIds: string[] = [];
      for (const row of buckets[name]) {
        const unit = toFusion(row);
        if (!unit) continue;
        pathIds.push(unit.id);
        if (!byId.has(unit.id)) byId.set(unit.id, unit);
        if (!seenPerPath[name].has(unit.id)) {
          seenPerPath[name].add(unit.id);
          ids[name].push(unit.id);
        }
      }
      paths.push({ name, ids: pathIds });
    }
    rewrites.push({ paths, ...(group.weight != null ? { weight: group.weight } : {}) });
  }
  const scores = fuseMultiRewrite(rewrites, k);
  const fused: FusionUnit[] = [];
  for (const [id, score] of scores) {
    const unit = byId.get(id);
    if (!unit) continue;
    fused.push({ ...unit, claimIds: [...unit.claimIds], sourceSegmentIds: [...unit.sourceSegmentIds], score: score.score, ranks: score.ranks });
  }
  fused.sort(compareScore);
  return { units: fused, ids };
}

function readAliases(value: unknown): ApprovedAlias[] {
  const rows = asJson<Array<{ entity_id?: unknown; label?: unknown; alias?: unknown }>>(value ?? []);
  if (!Array.isArray(rows)) return [];
  const out: ApprovedAlias[] = [];
  for (const row of rows) {
    if (!row || typeof row.entity_id !== "string") continue;
    out.push({
      entityId: row.entity_id,
      label: typeof row.label === "string" ? row.label : "",
      alias: typeof row.alias === "string" ? row.alias : "",
    });
  }
  return out;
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

/** Unit rows, segments, assets, claims, evidence and visible conflicts. One statement. RLS applies to every read. */
/**
 * Egress: hydration used `row_to_json`, which repeats every column name in every row. On a 50-unit pack the key names
 * and quoting were about half of the 51 KB sent per turn. Rows now travel as arrays in the column order below and are
 * rebuilt into the same objects here. Add a column to a list and to its CTE together.
 */
export const HYDRATE_UNIT_COLS = ["id", "unit_kind", "source_segment_ids", "claim_ids", "text", "context_header", "language", "time_from", "time_to", "authored_by_subject"] as const;
export const HYDRATE_SEGMENT_COLS = ["id", "native_text", "context_header", "version", "asset_id", "authored_by_subject", "start_ms", "end_ms"] as const;
export const HYDRATE_ASSET_COLS = ["id", "source_date_text", "source_date_from", "source_date_to", "metadata_json"] as const;
export const HYDRATE_CLAIM_COLS = ["id", "statement", "predicate", "polarity", "modality", "sensitivity", "assertion_kind"] as const;

export function rowArray(alias: string, cols: readonly string[]) {
  return sql.raw(`json_build_array(${cols.map((col) => `${alias}.${col}`).join(", ")})`);
}

export function objectsFrom<T>(cols: readonly string[], rows: unknown[][] | null | undefined): T[] {
  return (rows ?? []).map((row) => Object.fromEntries(cols.map((col, index) => [col, row[index]])) as T);
}

async function loadHydration(tx: Tx, scope: TurnScope, unitIds: string[]): Promise<Hydration> {
  const hasHeader = await hasContextHeaderColumns(tx);
  const headerCol = hasHeader ? sql.raw("context_header") : sql.raw("null::text as context_header");
  const result = await sql<{ payload: unknown }>`
    with base_units as (
      select id, unit_kind, source_segment_ids, claim_ids, text, ${headerCol}, language, time_from, time_to, authored_by_subject
      from retrieval_units
      where id = any(${unitIds}::uuid[])
        and workspace_id = ${scope.workspaceId}
        and subject_id = ${scope.subjectId}
        and snapshot_id = ${scope.snapshotId}
        and state = 'ACTIVE'
    ),
    visible_conflicts as (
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
        and (
          e.claim_id in (select unnest(claim_ids) from base_units)
          or e.other_claim_id in (select unnest(claim_ids) from base_units)
        )
    ),
    sibling_units as (
      select id, unit_kind, source_segment_ids, claim_ids, text, ${headerCol}, language, time_from, time_to, authored_by_subject
      from retrieval_units u
      where u.workspace_id = ${scope.workspaceId}
        and u.subject_id = ${scope.subjectId}
        and u.snapshot_id = ${scope.snapshotId}
        and u.state = 'ACTIVE'
        and not exists (select 1 from base_units b where b.id = u.id)
        and exists (
          select 1 from visible_conflicts c
          where c.a_id = any(u.claim_ids) or c.b_id = any(u.claim_ids)
        )
    ),
    units as (
      select * from base_units
      union all
      select * from sibling_units
    ),
    segs as (
      select id, native_text, ${headerCol}, version, asset_id, authored_by_subject, start_ms, end_ms
      from segments
      where id in (select unnest(source_segment_ids) from units)
        and workspace_id = ${scope.workspaceId}
        and subject_id = ${scope.subjectId}
        and review_state = 'APPROVED'
    ),
    asset_rows as (
      select a.id, a.source_date_text, a.source_date_from, a.source_date_to,
        -- readMeta uses only these keys. The whole document also holds file names and import fields (about 230 bytes an asset).
        jsonb_strip_nulls(jsonb_build_object(
          'title', v.metadata_json -> 'title',
          'authorRelation', v.metadata_json -> 'authorRelation',
          'sourceDatePrecision', v.metadata_json -> 'sourceDatePrecision',
          'datePrecision', v.metadata_json -> 'datePrecision'
        )) as metadata_json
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
      where id in (select unnest(claim_ids) from units)
        and workspace_id = ${scope.workspaceId}
        and subject_id = ${scope.subjectId}
        and review_state = 'APPROVED'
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
          or           ce.claim_id in (select a_id from visible_conflicts)
          or ce.claim_id in (select b_id from visible_conflicts)
        )
    )
    select json_build_object(
      'units', coalesce((select json_agg(${rowArray("u", HYDRATE_UNIT_COLS)}) from units u), '[]'::json),
      'segments', coalesce((select json_agg(${rowArray("s", HYDRATE_SEGMENT_COLS)}) from segs s), '[]'::json),
      'assets', coalesce((select json_agg(${rowArray("a", HYDRATE_ASSET_COLS)}) from asset_rows a), '[]'::json),
      'claims', coalesce((select json_agg(${rowArray("c", HYDRATE_CLAIM_COLS)}) from claim_rows c), '[]'::json),
      'evidence', coalesce((select json_agg(json_build_array(e.claim_id, e.segment_id)) from evidence e), '[]'::json),
      'conflicts', coalesce((select json_agg(row_to_json(visible_conflicts)) from visible_conflicts), '[]'::json),
      'restricted', coalesce((
        select json_agg(json_build_array(r.segment_id, r.quote, r.quote_char_start, r.quote_char_end))
        from app.restricted_quotes(${scope.workspaceId}, ${scope.subjectId}, array(select id from segs)) r
      ), '[]'::json)
    ) as payload
  `.execute(tx);

  const raw = asJson<{
    units: unknown[][];
    segments: unknown[][];
    assets: unknown[][];
    claims: unknown[][];
    evidence: Array<[string, string]>;
    conflicts: ConflictJson[];
    restricted?: Array<[string, string | null, number | null, number | null]>;
  }>(result.rows[0]?.payload ?? {});
  const payload = {
    units: objectsFrom<UnitRow>(HYDRATE_UNIT_COLS, raw.units),
    segments: objectsFrom<SegmentRow>(HYDRATE_SEGMENT_COLS, raw.segments),
    assets: objectsFrom<AssetRow>(HYDRATE_ASSET_COLS, raw.assets),
    claims: objectsFrom<ClaimRow>(HYDRATE_CLAIM_COLS, raw.claims),
    evidence: (raw.evidence ?? []).map(([claim_id, segment_id]) => ({ claim_id, segment_id })),
    conflicts: raw.conflicts ?? [],
  };

  const units = new Map<string, UnitRow>();
  for (const row of payload.units ?? []) units.set(row.id, row);
  const segments = new Map<string, SegmentRow>();
  for (const row of payload.segments ?? []) segments.set(row.id, row);
  const restricted = new Map<string, RestrictedQuote[]>();
  for (const [segmentId, quote, start, end] of raw.restricted ?? []) {
    restricted.set(segmentId, [...(restricted.get(segmentId) ?? []), { quote, start, end }]);
  }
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
  return { units, segments, assets, claims, conflicts, restricted };
}

/** Title words too common to name one story. */
const GENERIC_TITLE_WORDS = new Set(["letter", "letters", "note", "notes", "story", "stories", "chat", "recording", "interview", "questions", "capture", "guided", "with", "from", "about", "family"]);

/** Assets whose title shares a distinctive word (four letters or more) with the question's terms. */
export function titleNamedAssets(terms: readonly string[], hydration: Pick<Hydration, "assets">): Set<string> {
  const wanted = new Set(terms.map((term) => fold(term)).filter((term) => term.length >= 4 && !GENERIC_TITLE_WORDS.has(term)));
  const named = new Set<string>();
  if (wanted.size === 0) return named;
  for (const [assetId, asset] of hydration.assets) {
    const title = readMeta(asset?.metadata_json).title;
    if (!title) continue;
    const words = fold(title).split(/[^\p{L}\p{N}]+/u);
    if (words.some((word) => wanted.has(word))) named.add(assetId);
  }
  return named;
}

function emptyPack(snapshotId: string): EvidencePack {
  return { snapshotId, units: [], claims: [], conflicts: [], tokenEstimate: 0 };
}

function packEvidence(scope: TurnScope, packed: Draft[], hydration: Hydration): EvidencePack {
  const packedClaimIds = new Set(packed.flatMap((unit) => unit.claimIds));
  const conflicts = hydration.conflicts.filter(
    (pair) =>
      hydration.claims.has(pair[0]) &&
      hydration.claims.has(pair[1]) &&
      (packedClaimIds.has(pair[0]) || packedClaimIds.has(pair[1])),
  );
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
    // Authorship decides the class of the segment (owner decision, 2026-12-04). A claim that merely documents a line the
    // subject said does not make their own words third-party text. An inferred claim keeps its class.
    if (unit.authoredBySubject && assertionKind !== "INFERRED") assertionKind = "SUBJECT_DIRECT";
    return {
      unitId: unit.id,
      unitKind: unit.unitKind,
      segmentId: unit.segmentId,
      assetId: unit.assetId,
      segmentVersion: unit.segmentVersion,
      text: unit.text,
      ...(unit.contextHeader ? { contextHeader: unit.contextHeader } : {}),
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
      ...(unit.audioWithheld ? { audioWithheld: true } : {}),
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

type PreparedCall = {
  query: ReturnType<typeof candidateCall>;
  weight?: number;
};

type Prepared = {
  vectorMode: "exact" | "hnsw" | "skipped";
  authorizedUnitCount: number;
  authorizedAssetCount: number;
  lexical: string;
  rejectPhrases: string[];
  query: ReturnType<typeof candidateCall>;
  calls: PreparedCall[];
};

async function prepare(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  knobs: Knobs,
  opts?: RetrieveOptions,
): Promise<Prepared> {
  const ctx = await loadContext(tx, scope, knobs);
  const expectedDims = Number(ctx.dims);
  if (queryEmbedding && queryEmbedding.length !== expectedDims) throw new Error("query embedding dimension mismatch");
  const authorizedUnitCount = Number(ctx.n ?? 0);
  const authorizedAssetCount = Number(ctx.asset_count ?? 0);
  const vectorMode = selectVectorMode(authorizedUnitCount, queryEmbedding != null);
  const aliases = readAliases(ctx.aliases);
  const qtext = query.normalized || query.raw;
  const expansion = expandAliases(qtext, aliases);
  const lexical = lexicalText(expansion.text, query.language);
  const literal = queryEmbedding && vectorMode !== "skipped" ? vectorLiteral(queryEmbedding) : null;
  const effectivePerPath = opts?.perPath != null ? knobs.perPath : vectorMode === "hnsw" ? PER_PATH_LIMIT_HNSW : knobs.perPath;
  const primaryCall = candidateCall(scope, lexical, literal, effectivePerPath);
  const calls: PreparedCall[] = [{ query: primaryCall }];
  const rejectPhrases = [...expansion.rejectPhrases];

  if (opts?.rewrites && opts.rewrites.length > 0) {
    for (const rewrite of opts.rewrites) {
      if (rewrite.embedding && rewrite.embedding.length !== expectedDims) {
        throw new Error("query embedding dimension mismatch");
      }
      const rText = rewrite.query.normalized || rewrite.query.raw;
      const rExpansion = expandAliases(rText, aliases);
      for (const phrase of rExpansion.rejectPhrases) {
        if (!rejectPhrases.includes(phrase)) rejectPhrases.push(phrase);
      }
      const rLexical = lexicalText(rExpansion.text, rewrite.query.language);
      const rLiteral = rewrite.embedding ? vectorLiteral(rewrite.embedding) : null;
      calls.push({
        query: candidateCall(scope, rLexical, rLiteral, effectivePerPath),
        ...(rewrite.weight != null ? { weight: rewrite.weight } : {}),
      });
    }
  } else if (opts?.history && opts.history.length > 0) {
    const locale: Locale = opts.locale ?? (query.language === "vi" ? "vi" : "en");
    const formulations = buildContextRewrites(query.raw, opts.history, locale);
    for (const extra of formulations.slice(1)) {
      const rExpansion = expandAliases(extra, aliases);
      for (const phrase of rExpansion.rejectPhrases) {
        if (!rejectPhrases.includes(phrase)) rejectPhrases.push(phrase);
      }
      const rLexical = lexicalText(rExpansion.text, query.language);
      if (rLexical && rLexical !== lexical) {
        calls.push({ query: candidateCall(scope, rLexical, null, effectivePerPath) });
      }
    }
  }

  return {
    vectorMode,
    authorizedUnitCount,
    authorizedAssetCount,
    lexical,
    rejectPhrases,
    query: primaryCall,
    calls,
  };
}

/**
 * Authorized hybrid retrieval. `tx` is the viewer's `withActor` transaction.
 * Three statements at most for a single query: context, one candidate function call, one hydration.
 * Context-dependent follow-ups with history or explicit rewrites fuse multiple candidate calls via RRF.
 * The function applies the 0018 predicate. Hydration reads unit text under RLS.
 */
/**
 * Retrieve one evidence pack. A two-part question whose top units name someone the question does not gets one more
 * code-run hop on those names (second-hop.ts): no model call, the same embedding, at most a few appended units.
 */
export async function retrieve(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  opts?: RetrieveOptions,
): Promise<EvidencePack> {
  const started = Date.now();
  const first = await retrieveOnce(tx, scope, query, queryEmbedding, opts);
  if (opts?.secondHop === false || process.env.RETRIEVE_SECOND_HOP === "off") return first;
  if (first.units.length === 0 || !isTwoPartQuestion(query.raw)) return first;
  // The hop runs inside the turn's retrieval deadline. Skip it only when too little of that deadline remains.
  // A hop that pushed the turn past its deadline would turn an answer into "the stories could not be searched".
  if (Date.now() - started > hopFirstBudgetMs(opts?.retrieveBudgetMs)) return first;
  const names = hopNames(query.raw, first);
  if (names.length === 0) return first;
  const hopQuery = extractQuery(hopQueryText(names, query));
  // One plain retrieval: no history rewrites or caller-supplied rewrites, which would fan the hop out into more queries.
  const hopOpts: RetrieveOptions = {
    ...(opts?.perPath != null ? { perPath: opts.perPath } : {}),
    ...(opts?.trigramThreshold != null ? { trigramThreshold: opts.trigramThreshold } : {}),
    ...(opts?.rrfK != null ? { rrfK: opts.rrfK } : {}),
    ...(opts?.tokenBudget != null ? { tokenBudget: opts.tokenBudget } : {}),
    ...(opts?.packMax != null ? { packMax: opts.packMax } : {}),
    ...(opts?.diversityCap != null ? { diversityCap: opts.diversityCap } : {}),
    ...(opts?.priorSegmentIds ? { priorSegmentIds: opts.priorSegmentIds } : {}),
  };
  const hop = await retrieveOnce(tx, scope, { ...hopQuery, timeFrom: query.timeFrom, timeTo: query.timeTo }, queryEmbedding, hopOpts);
  const merged = mergeHop(first, hop);
  if (opts?.trace) opts.trace.secondHop = { names: names.length, added: merged.added };
  return merged.pack;
}

/** Matches the turn retrieve deadline. The hop runs only when at least HOP_MIN_MS of that budget remains. */
const RETRIEVE_BUDGET_MS = 1_500;

/** How long the first retrieval may take before the hop is skipped. */
export function hopFirstBudgetMs(retrieveBudgetMs = RETRIEVE_BUDGET_MS): number {
  const raw = Number(process.env.RETRIEVE_HOP_FIRST_MS);
  const budget = Number.isFinite(retrieveBudgetMs) && retrieveBudgetMs > 0 ? retrieveBudgetMs : RETRIEVE_BUDGET_MS;
  return hopElapsedCap(budget, Number.isFinite(raw) && raw > 0 ? raw : undefined);
}

async function retrieveOnce(
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  opts?: RetrieveOptions,
): Promise<EvidencePack> {
  checkScope(scope);
  const knobs = readKnobs(opts);
  const timings = opts?.timings;
  const prepared = await step(timings, "context", () => prepare(tx, scope, query, queryEmbedding, knobs, opts));

  const rawGroups = await step(timings, "candidates", async () => {
    const groups: Array<{ hits: HitRow[]; weight?: number }> = [];
    for (const call of prepared.calls) {
      const res = await call.query.execute(tx);
      groups.push({ hits: res.rows, ...(call.weight != null ? { weight: call.weight } : {}) });
    }
    return groups;
  });
  const trace: RetrievalTrace = {
    candidates: { fts: [], trigram: [], vector: [] },
    hiddenSegmentDrops: 0,
    vectorMode: prepared.vectorMode,
    authorizedUnitCount: prepared.authorizedUnitCount,
  };
  const allRows = rawGroups.flatMap((group) => group.hits);
  if (allRows.length === 0) {
    if (opts?.trace) Object.assign(opts.trace, trace);
    return emptyPack(scope.snapshotId);
  }

  const unitIds = [...new Set(allRows.map((row) => row.unit_id))];
  const hydration = await step(timings, "hydration", () => loadHydration(tx, scope, unitIds));
  const kinship = kinshipToneTokens(query);
  const keepHit = (hit: HitRow): boolean => {
    const unit = hydration.units.get(hit.unit_id);
    if (!unit) return false;
    if (toneCollisionOnly({ text: unit.text, contextHeader: unit.context_header, language: unit.language }, kinship, query.terms)) return false;
    return !prepared.rejectPhrases.some((phrase) => textHasPhrase(unit.text, phrase));
  };
  const keptGroups = rawGroups.map((group) => ({
    hits: group.hits.filter(keepHit),
    ...(group.weight != null ? { weight: group.weight } : {}),
  }));
  const fused = fuseHitGroups(keptGroups, hydration.units, knobs.rrfK);
  trace.candidates = fused.ids;
  if (fused.units.length === 0) {
    trace.hiddenSegmentDrops = unitIds.length;
    if (opts?.trace) Object.assign(opts.trace, trace);
    return emptyPack(scope.snapshotId);
  }

  const leaders = channelLeadersFor(query, prepared.lexical);
  // Explicit English second-person address ("you"/"your"): cap non-subject channel leaders to 1 so interviewer-question
  // segments do not crowd out subject answers (Vietnamese folds "có" to "co", so avoid folding-based checks here).
  const directSecondPerson = /\b(you|your|yours|you're|you’re|yourself)\b/i.test(query.raw);
  const rescored = applyPriorSegmentPenalty(rescoreUnits(fused.units, query), opts?.priorSegmentIds);
  const collapsed = reserveChannelLeaders(
    compactPathRanks(collapseClaimsIntoWindows(rescored)),
    leaders,
    directSecondPerson ? { maxNonSubjectLeaders: 1 } : undefined,
  );
  const pool = [...hydration.units.values()].flatMap((row) => {
    const unit = toFusion(row);
    return unit ? [unit] : [];
  });
  const withSiblings = insertContradictionSiblings(collapsed, hydration.conflicts, pool);
  const attached = attachSegments(withSiblings, hydration.segments, hydration.restricted);
  trace.hiddenSegmentDrops = attached.hiddenSegmentDrops;
  if (opts?.trace) Object.assign(opts.trace, trace);
  // Diversity counts units, not segments, so one window cannot use up its asset's cap by itself.
  const diversityCap = effectiveDiversityCap(prepared.authorizedAssetCount, knobs.diversityCapOverride);
  const diverseGroups = applyDiversity(
    attached.groups.map((group) => ({ assetId: group[0]?.assetId ?? "", group })),
    diversityCap,
  ).map((entry) => entry.group);
  // Breadth first: each unit's best-matching segment, then the rest of each window (segments.ts leadFirst).
  // Keep compact top-ranked windows (such as a short email with preface + body) intact so their header segment is not dropped.
  // A question that names a story by its title ("the 2021 garden letter") gets that whole short story, so its last
  // lines (a sign-off, a closing date) come along even when the story is not in the top two (talk QA 2026-12-12).
  const named = titleNamedAssets(query.terms, hydration);
  const diverse = leadFirst(diverseGroups, query.terms, fold, {
    preserveTopGroups: 2,
    maxGroupChars: 1_200,
    preserveGroup: (group) => named.has(group[0]?.assetId ?? ""),
  });
  const packed = packUnits(diverse, { budget: knobs.budget, max: knobs.packMax });
  if (packed.packed.length === 0) return emptyPack(scope.snapshotId);
  return packEvidence(scope, packed.packed, hydration);
}

async function planText(tx: Tx, query: ReturnType<typeof candidateCall>, analyze: boolean): Promise<string> {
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
