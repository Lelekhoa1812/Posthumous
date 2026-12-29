import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RetrievalQuery, TurnScope } from "../../src/types";
import type { RetrievalTimings } from "../../src/retrieve/index";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
delete process.env.NEON_POSTGRES_URL_DIRECT;
process.env.NEON_POSTGRES_URL = testUrl;

const { createRetrieveFixture, deleteRetrieveFixture, deleteScaleSnapshot, sweepRetrieveFixtures, fakeEmbedding, EMBEDDING_MODEL_ID, createScaleCorpus, addScaleUnits } = await import("../helpers/retrieve-fixture");
const { analyzeCandidate, explainRetrieval, retrieve } = await import("../../src/retrieve/index");
const { closeDb, getPool, sql, withActor, withOwner } = await import("@posthumous/db");
const { Client } = createRequire(fileURLToPath(new URL("../../../db/package.json", import.meta.url)))("pg") as {
  Client: new (config: { connectionString: string }) => DirectClient;
};

type DirectClient = {
  connect(): Promise<void>;
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
  end(): Promise<void>;
};

/** Direct test endpoint. A new client here is a backend that has not loaded vector.so. */
function directTestUrl(): string {
  const raw = process.env.NEON_POSTGRES_URL;
  if (!raw) throw new Error("NEON_POSTGRES_URL is not set");
  const url = new URL(raw.replace("sslmode=require", "sslmode=verify-full"));
  url.hostname = url.hostname.replace("-pooler", "");
  return url.toString();
}

async function withDirectClient<T>(run: (client: DirectClient) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: directTestUrl() });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

const ACTOR_SQL = `
  with account as (
    select set_config('app.account_id', $1, true) as account_id
  ),
  role as (
    select set_config('role', 'posthumous_app', true) as role
    from account
  )
  select account.account_id, role.role from account, role
`;

/** Actor setup, then the retrieval function. The function is the first statement that touches vector. */
async function retrieveOnClient(client: DirectClient, fx: Fixture): Promise<string[]> {
  await client.query("begin");
  try {
    await client.query(ACTOR_SQL, [fx.viewerId]);
    const literal = `[${fakeEmbedding(1).join(",")}]`;
    const result = await client.query<{ unit_id: string }>(
      `select unit_id
       from app.retrieve_candidates($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, 30)`,
      [fx.workspaceId, fx.subjectId, fx.pinnedSnapshotId, EMBEDDING_MODEL_ID, "hue", literal],
    );
    await client.query("commit");
    return result.rows.map((row) => row.unit_id);
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* the transaction may already be closed */
    }
    throw error;
  }
}

type Fixture = Awaited<ReturnType<typeof createRetrieveFixture>>;

function hueQuery(): RetrievalQuery {
  return {
    raw: "hue",
    normalized: "hue",
    language: "vi",
    terms: ["hue"],
    entities: [],
    timeFrom: "1970-01-01",
    timeTo: "1970-12-31",
    negated: false,
  };
}

function scopeOf(fx: Fixture): TurnScope {
  return {
    accountId: fx.viewerId,
    workspaceId: fx.workspaceId,
    subjectId: fx.subjectId,
    snapshotId: fx.pinnedSnapshotId,
    policyEpoch: fx.policyEpoch,
    embeddingModelId: EMBEDDING_MODEL_ID,
  };
}

function note(line: string): void {
  console.info(line);
  appendFileSync("/tmp/posthumous-retrieve-metrics.txt", `${line}\n`);
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const left = sorted[lo] ?? 0;
  const right = sorted[hi] ?? left;
  return left + (right - left) * (pos - lo);
}

describe("authorized hybrid retrieval", () => {
  let fx: Fixture;

  beforeAll(async () => {
    fx = await createRetrieveFixture();
  });

  afterAll(async () => {
    try {
      if (fx) await deleteRetrieveFixture(fx);
      await sweepRetrieveFixtures();
      const size = await withOwner(async (tx) => {
        const row = await sql<{ pretty: string }>`select pg_size_pretty(pg_database_size(current_database())) as pretty`.execute(tx);
        return row.rows[0]?.pretty ?? "unknown";
      });
      note(`database size after cleanup ${size}`);
    } finally {
      await closeDb();
    }
  });

  function forbid(ids: string[]) {
    expect(ids).not.toContain(fx.restrictedUnitId);
    expect(ids).not.toContain(fx.otherSnapshotUnitId);
    expect(ids).not.toContain(fx.otherTenantUnitId);
  }

  it("keeps restricted, unpinned and other-tenant units out of every path", async () => {
    const trace = { candidates: { fts: [], trigram: [], vector: [] }, hiddenSegmentDrops: 0, vectorMode: "skipped" as const, authorizedUnitCount: 0 };
    const timings: RetrievalTimings = { statements: [] };
    const pack = await withActor({ accountId: fx.viewerId }, (tx) =>
      retrieve(tx, scopeOf(fx), hueQuery(), fakeEmbedding(1), { trace, timings }),
    );

    expect(timings.statements.map((sample) => sample.name)).toEqual(["context", "candidates", "hydration"]);
    forbid(trace.candidates.fts);
    forbid(trace.candidates.trigram);
    forbid(trace.candidates.vector);
    expect(trace.candidates.fts).toContain(fx.familyWindowId);
    expect(trace.candidates.trigram).toContain(fx.familyWindowId);
    expect(trace.candidates.vector).toContain(fx.familyWindowId);
    expect(trace.vectorMode).toBe("exact");
    expect(trace.authorizedUnitCount).toBe(fx.pinnedVisibleUnits);
    expect(trace.hiddenSegmentDrops).toBeGreaterThanOrEqual(1);

    const ids = pack.units.map((unit) => unit.unitId);
    forbid(ids);
    expect(ids).toContain(fx.familyWindowId);
    expect(ids).not.toContain(fx.familyClaimUnitId);
    expect(ids).not.toContain(fx.danglingUnitId);
    expect(JSON.stringify(pack)).not.toContain(fx.marker);

    const window = pack.units.find((unit) => unit.unitId === fx.familyWindowId);
    expect(window?.text).toContain("Huế");
    expect(window?.claimIds).toContain(fx.claimAId);
    expect(window?.sourceTitle).toBe("Letter from Huế");
    expect(window?.contributorRelation).toBe("daughter");
    expect(window?.timePrecision).toBe("YEAR");
    expect(window?.startMs).toBe(1_000);
    expect(window?.ranks.fts).toBeGreaterThan(0);
    expect(window?.score).toBeGreaterThan(0);
    expect(pack.tokenEstimate).toBeGreaterThan(0);
    expect(pack.snapshotId).toBe(fx.pinnedSnapshotId);

    const pair = [fx.claimAId, fx.claimBId].sort();
    expect(pack.conflicts).toEqual([pair]);
    expect(pack.claims.map((claim) => claim.claimId)).toContain(fx.claimBId);
    expect(pack.claims.map((claim) => claim.claimId)).not.toContain(fx.claimCId);
    expect(pack.conflicts.flat()).not.toContain(fx.claimCId);
  });

  it("returns no rows for another tenant when the family viewer selects directly", async () => {
    await withActor({ accountId: fx.viewerId }, async (tx) => {
      const byWorkspace = await tx.selectFrom("retrieval_units").select("id").where("workspace_id", "=", fx.otherWorkspaceId).execute();
      const byId = await tx.selectFrom("retrieval_units").select("id").where("id", "=", fx.otherTenantUnitId).execute();
      const hiddenClaim = await tx.selectFrom("claims").select("id").where("id", "=", fx.claimCId).execute();
      expect(byWorkspace).toHaveLength(0);
      expect(byId).toHaveLength(0);
      expect(hiddenClaim).toHaveLength(0);
    });
  });

  it("finds Huế from a diacritics-free query and from lexical search alone", async () => {
    const trace = { candidates: { fts: [], trigram: [], vector: [] }, hiddenSegmentDrops: 0, vectorMode: "exact" as const, authorizedUnitCount: 0 };
    const pack = await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scopeOf(fx), hueQuery(), null, { trace }));
    expect(trace.vectorMode).toBe("skipped");
    expect(trace.candidates.vector).toEqual([]);
    forbid(trace.candidates.fts);
    forbid(trace.candidates.trigram);
    expect(pack.units.some((unit) => unit.text.includes("Huế"))).toBe(true);
    expect(JSON.stringify(pack)).not.toContain(fx.marker);
  });

  it("returns the visible unit on the vector leg and hides the others", async () => {
    const trace = { candidates: { fts: [], trigram: [], vector: [] }, hiddenSegmentDrops: 0, vectorMode: "skipped" as const, authorizedUnitCount: 0 };
    await withActor({ accountId: fx.viewerId }, (tx) =>
      retrieve(tx, scopeOf(fx), hueQuery(), fakeEmbedding(1), { trace }),
    );
    expect(trace.vectorMode).toBe("exact");
    expect(trace.candidates.vector).toContain(fx.familyWindowId);
    forbid(trace.candidates.vector);
  });

  it("loads vector on a fresh direct backend", async () => {
    expect(new URL(directTestUrl()).hostname.includes("-pooler")).toBe(false);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const ids = await withDirectClient((client) => retrieveOnClient(client, fx));
      expect(ids, `fresh backend ${attempt}`).toContain(fx.familyWindowId);
    }
  });

  it("accepts placeholder extension settings on a fresh direct backend", async () => {
    const ids = await withDirectClient(async (client) => {
      for (const name of [
        "hnsw.iterative_scan",
        "hnsw.ef_search",
        "hnsw.max_scan_tuples",
        "pg_trgm.word_similarity_threshold",
      ]) {
        await client.query("select set_config($1, '', false)", [name]);
      }
      return retrieveOnClient(client, fx);
    });
    expect(ids).toContain(fx.familyWindowId);
  });

  it("explains the statements the planner uses", async () => {
    const plans = await withActor({ accountId: fx.viewerId }, (tx) =>
      explainRetrieval(tx, scopeOf(fx), hueQuery(), fakeEmbedding(1)),
    );
    const version = await withOwner((tx) =>
      sql<{ extversion: string }>`select extversion from pg_extension where extname = 'vector'`.execute(tx),
    );
    const redact = (plan: string) => plan.replace(/'\[.*?\]'::halfvec\(\d+\)/g, "'[…]'::halfvec(2048)");
    console.info(`pgvector ${version.rows[0]?.extversion ?? "missing"}`);
    console.info(`EXPLAIN natural:\n${redact(plans.natural)}`);
    console.info(`EXPLAIN index:\n${redact(plans.index)}`);
    expect(plans.natural.length).toBeGreaterThan(0);
    expect(plans.index.length).toBeGreaterThan(0);
  });

  it("reports p50 and p95 over 30 runs, network included", async () => {
    const rtts: number[] = [];
    await withActor({ accountId: fx.viewerId }, async (tx) => {
      for (let i = 0; i < 20; i += 1) {
        const started = performance.now();
        await sql`select 1 as ok`.execute(tx);
        rtts.push(performance.now() - started);
      }
    });
    rtts.sort((a, b) => a - b);
    note(`select 1 rtt ms n=20 p50=${quantile(rtts, 0.5).toFixed(1)} p95=${quantile(rtts, 0.95).toFixed(1)}`);

    const samples: number[] = [];
    const embedding = fakeEmbedding(1);
    const scope = scopeOf(fx);
    const query = hueQuery();
    for (let i = 0; i < 30; i += 1) {
      const started = performance.now();
      await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scope, query, embedding));
      samples.push(performance.now() - started);
    }
    samples.sort((a, b) => a - b);
    const p50 = quantile(samples, 0.5);
    const p95 = quantile(samples, 0.95);
    const line = `retrieval latency ms n=30 p50=${p50.toFixed(1)} p95=${p95.toFixed(1)} min=${samples[0]?.toFixed(1)} max=${samples[29]?.toFixed(1)}`;
    note(line);
    expect(p50).toBeGreaterThan(0);
    expect(p95).toBeGreaterThanOrEqual(p50);
    expect(p95).toBeLessThan(15_000);
  }, 300_000);

  it("applies the 0018 predicate inside the retrieval function", async () => {
    const sensId = randomUUID();
    const deadId = randomUUID();
    const vector = `[${fakeEmbedding(1).join(",")}]`;
    try {
      await withOwner(async (tx) => {
        await sql`
          insert into retrieval_units (
            id, workspace_id, subject_id, snapshot_id, unit_kind, source_segment_ids, claim_ids,
            text, language, audience_id, authored_by_subject, state, sensitivity
          ) values
            (
              ${sensId}::uuid, ${fx.workspaceId}::uuid, ${fx.subjectId}::uuid, ${fx.pinnedSnapshotId}::uuid,
              'SEGMENT_WINDOW', '{}'::uuid[], '{}'::uuid[],
              'Hue restricted sensitivity', 'en', ${fx.familyAudienceId}::uuid, true, 'ACTIVE', 'RESTRICTED'
            ),
            (
              ${deadId}::uuid, ${fx.workspaceId}::uuid, ${fx.subjectId}::uuid, ${fx.pinnedSnapshotId}::uuid,
              'SEGMENT_WINDOW', '{}'::uuid[], '{}'::uuid[],
              'Hue tombstoned row', 'en', ${fx.familyAudienceId}::uuid, true, 'TOMBSTONED', 'NORMAL'
            )
        `.execute(tx);
      });

      const listener = await functionHits(fx.viewerId, fx.workspaceId, fx.subjectId, fx.pinnedSnapshotId, "hue", vector);
      const listenerIds = listener.map((row) => row.unit_id);
      expect(listenerIds).toContain(fx.familyWindowId);
      expect(listenerIds).not.toContain(sensId);
      expect(listenerIds).not.toContain(deadId);
      expect(listenerIds).not.toContain(fx.restrictedUnitId);
      expect(listenerIds).not.toContain(fx.otherSnapshotUnitId);
      expect(listenerIds).not.toContain(fx.otherTenantUnitId);

      const steward = await functionHits(fx.ownerId, fx.workspaceId, fx.subjectId, fx.pinnedSnapshotId, "hue", vector);
      const stewardIds = steward.map((row) => row.unit_id);
      expect(stewardIds).toContain(sensId);
      expect(stewardIds).toContain(fx.restrictedUnitId);
      expect(stewardIds).not.toContain(deadId);
      expect(stewardIds).not.toContain(fx.otherSnapshotUnitId);

      const outsider = await functionHits(fx.outsiderId, fx.workspaceId, fx.subjectId, fx.pinnedSnapshotId, "hue", vector);
      expect(outsider).toHaveLength(0);

      const oldSnapshot = await functionHits(fx.viewerId, fx.workspaceId, fx.subjectId, fx.otherSnapshotId, "hue", vector);
      const oldIds = oldSnapshot.map((row) => row.unit_id);
      expect(oldIds).toContain(fx.otherSnapshotUnitId);
      expect(oldIds).not.toContain(fx.familyWindowId);
      expect(oldIds).not.toContain(sensId);
      expect(oldIds).not.toContain(deadId);
    } finally {
      await withOwner(async (tx) => {
        await sql`delete from retrieval_units where id = any(${[sensId, deadId]}::uuid[])`.execute(tx);
      });
    }
  });

  it("returns the diacritic unit when folded decoys would fill the limit", async () => {
    const targetId = randomUUID();
    const decoyIds = Array.from({ length: 40 }, () => randomUUID());
    try {
      await withOwner(async (tx) => {
        await sql`
          insert into retrieval_units (
            id, workspace_id, subject_id, snapshot_id, unit_kind, source_segment_ids, claim_ids,
            text, language, audience_id, authored_by_subject, state, sensitivity
          )
          select id, ${fx.workspaceId}::uuid, ${fx.subjectId}::uuid, ${fx.pinnedSnapshotId}::uuid,
            'SEGMENT_WINDOW', '{}'::uuid[], '{}'::uuid[],
            case when id = ${targetId}::uuid then 'bà nội ở xa' else 'ba noi ba noi ba noi' end,
            'vi', ${fx.familyAudienceId}::uuid, true, 'ACTIVE', 'NORMAL'
          from unnest(${[...decoyIds, targetId]}::uuid[]) as id
        `.execute(tx);
      });
      const hits = await functionHits(fx.viewerId, fx.workspaceId, fx.subjectId, fx.pinnedSnapshotId, "bà nội", null);
      const fts = hits.filter((row) => row.path_name === "fts").map((row) => row.unit_id);
      expect(fts).toContain(targetId);
      for (const id of decoyIds) expect(fts).not.toContain(id);
    } finally {
      await withOwner(async (tx) => {
        await sql`delete from retrieval_units where id = any(${[...decoyIds, targetId]}::uuid[])`.execute(tx);
      });
    }
  });

  it("keeps a 10k call under 60 ms and exact recall for a small subject", async () => {
    let snapshotId: string | null = null;
    const farIds: string[] = [];
    try {
      const corpus = await createScaleCorpus(fx, 2_000);
      snapshotId = corpus.snapshotId;
      const scope = { ...scopeOf(fx), snapshotId: corpus.snapshotId };
      const embedding = Array.from({ length: 2048 }, () => 0.01);
      const query = hueQuery();

      const small = { candidates: { fts: [] as string[], trigram: [] as string[], vector: [] as string[] }, hiddenSegmentDrops: 0, vectorMode: "skipped" as const, authorizedUnitCount: 0 };
      const smallTimings: RetrievalTimings = { statements: [] };
      await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scope, query, embedding, { trace: small, timings: smallTimings }));
      expect(small.authorizedUnitCount).toBe(2_000);
      expect(small.vectorMode).toBe("exact");
      expect(smallTimings.statements.length).toBeLessThanOrEqual(3);
      forbid(small.candidates.fts);
      forbid(small.candidates.trigram);
      forbid(small.candidates.vector);
      expect(small.candidates.fts).not.toContain(corpus.restrictedUnitId);
      expect(small.candidates.trigram).not.toContain(corpus.restrictedUnitId);
      expect(small.candidates.vector).not.toContain(corpus.restrictedUnitId);

      const at2k = await sampleCandidate(scope, embedding, query);
      await addScaleUnits(fx, corpus.snapshotId, 8_000);
      // The bulk insert leaves planner statistics stale until autovacuum catches up; measure the settled plan.
      await withOwner(async (tx) => {
        await sql`analyze retrieval_units, unit_embeddings`.execute(tx);
      });

      const large = { candidates: { fts: [] as string[], trigram: [] as string[], vector: [] as string[] }, hiddenSegmentDrops: 0, vectorMode: "skipped" as const, authorizedUnitCount: 0 };
      const largeTimings: RetrievalTimings = { statements: [] };
      await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scope, query, embedding, { trace: large, timings: largeTimings }));
      expect(large.authorizedUnitCount).toBe(10_000);
      expect(large.vectorMode).toBe("hnsw");
      expect(largeTimings.statements.length).toBeLessThanOrEqual(3);
      forbid(large.candidates.fts);
      forbid(large.candidates.trigram);
      forbid(large.candidates.vector);
      expect(large.candidates.fts).not.toContain(corpus.restrictedUnitId);
      expect(large.candidates.trigram).not.toContain(corpus.restrictedUnitId);
      expect(large.candidates.vector).not.toContain(corpus.restrictedUnitId);

      const at10k = await sampleCandidate(scope, embedding, query);
      note(
        `scale execution ms 2k planningP50=${at2k.planningP50.toFixed(2)} execP50=${at2k.executionP50.toFixed(2)} execP95=${at2k.executionP95.toFixed(2)}`,
      );
      note(
        `scale execution ms 10k planningP50=${at10k.planningP50.toFixed(2)} execP50=${at10k.executionP50.toFixed(2)} execP95=${at10k.executionP95.toFixed(2)}`,
      );
      const redacted = at10k.sample.replace(/'\[.*?\]'::halfvec\(\d+\)/g, "'[…]'::halfvec(2048)");
      for (const line of redacted.split("\n")) {
        if (/Scan|Execution Time|Planning Time|Rows Removed|Bitmap|Filter:/.test(line)) note(line.trim());
      }
      const nested = await nestedFunctionPlan(scope, embedding, query.raw);
      for (const line of nested.split("\n")) {
        if (/Index|Bitmap|Execution Time|Seq Scan|Function Scan/.test(line)) note(line.trim().slice(0, 240));
      }
      expect(nested).toMatch(/retrieval_units_tsv|retrieval_units_trgm/);
      expect(nested).toMatch(/unit_embeddings_nim_8b_2048/);
      note(`scale 60ms gate ${at10k.executionP95 <= 60 ? "met" : "not met"}`);
      expect(at10k.executionP95).toBeLessThanOrEqual(60);

      const farQuery = `[${Array.from({ length: 2048 }, () => "0.02").join(",")}]`;
      const farVector = `[${Array.from({ length: 2048 }, (_, index) => (index % 2 === 0 ? "0.05" : "-0.05")).join(",")}]`;
      const placed = await withOwner(async (tx) => {
        const snap = await sql<{ id: string; audience_id: string }>`
          select s.id, a.id as audience_id
          from snapshots s
          join audiences a on a.workspace_id = s.workspace_id and a.subject_id = s.subject_id
          where s.subject_id = ${fx.otherSubjectId}::uuid and s.status = 'PUBLISHED'
          limit 1
        `.execute(tx);
        const row = snap.rows[0];
        if (!row) throw new Error("missing small snapshot");
        const inserted = await sql<{ id: string }>`
          insert into retrieval_units (
            workspace_id, subject_id, snapshot_id, unit_kind, source_segment_ids, claim_ids,
            text, language, audience_id, authored_by_subject, state
          )
          select ${fx.otherWorkspaceId}::uuid, ${fx.otherSubjectId}::uuid, ${row.id}::uuid,
            'SEGMENT_WINDOW', array[gen_random_uuid()]::uuid[], '{}'::uuid[],
            'far point ' || g.i::text, 'en', ${row.audience_id}::uuid, true, 'ACTIVE'
          from generate_series(1, 40) as g(i)
          returning id
        `.execute(tx);
        const ids = inserted.rows.map((item) => item.id);
        await sql`
          insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
          select ${fx.otherWorkspaceId}::uuid, id, ${EMBEDDING_MODEL_ID}, ${farVector}::vector
          from unnest(${ids}::uuid[]) as id
        `.execute(tx);
        return { snapshotId: row.id, ids };
      });
      farIds.push(...placed.ids);
      const exactIds = await withOwner(async (tx) => {
        const result = await sql<{ id: string }>`
          select u.id
          from retrieval_units u
          join unit_embeddings e on e.unit_id = u.id and e.embedding_model_id = ${EMBEDDING_MODEL_ID}
          where u.workspace_id = ${fx.otherWorkspaceId}::uuid
            and u.subject_id = ${fx.otherSubjectId}::uuid
            and u.snapshot_id = ${placed.snapshotId}::uuid
            and u.state = 'ACTIVE'
            and u.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
          order by e.embedding::halfvec(2048) <=> ${farQuery}::halfvec(2048), u.id
          limit 30
        `.execute(tx);
        return result.rows.map((row) => row.id);
      });
      const recalled = (await functionHits(fx.outsiderId, fx.otherWorkspaceId, fx.otherSubjectId, placed.snapshotId, "", farQuery))
        .filter((row) => row.path_name === "vector")
        .map((row) => row.unit_id);
      const overlap = recalled.filter((id) => exactIds.includes(id)).length;
      note(`small subject recall ${exactIds.length === 0 ? "empty" : (overlap / exactIds.length).toFixed(3)} k=${exactIds.length} got=${recalled.length}`);
      expect(recalled).toEqual(exactIds);

      const gucs = await withActor({ accountId: fx.viewerId }, async (tx) => {
        await sql`select set_config('enable_seqscan', 'on', true)`.execute(tx);
        await sql`select set_config('hnsw.iterative_scan', 'off', true)`.execute(tx);
        await sql`select set_config('hnsw.ef_search', '40', true)`.execute(tx);
        await sql`
          select unit_id from app.retrieve_candidates(
            ${fx.otherWorkspaceId}::uuid, ${fx.otherSubjectId}::uuid, ${placed.snapshotId}::uuid,
            ${EMBEDDING_MODEL_ID}, '', ${farQuery}, 30
          )
        `.execute(tx);
        await sql`
          select unit_id from app.retrieve_candidates(
            ${scope.workspaceId}::uuid, ${scope.subjectId}::uuid, ${scope.snapshotId}::uuid,
            ${EMBEDDING_MODEL_ID}, 'hue', ${farQuery}, 30
          )
        `.execute(tx);
        const after = await sql<{ seq: string; iter: string; ef: string }>`
          select current_setting('enable_seqscan') as seq,
            current_setting('hnsw.iterative_scan') as iter,
            current_setting('hnsw.ef_search') as ef
        `.execute(tx);
        return after.rows[0];
      });
      expect(gucs?.seq).toBe("on");
      expect(gucs?.iter).toBe("off");
      expect(gucs?.ef).toBe("40");

      const bytes = await databaseBytes();
      const room = 1024 * 1024 * 1024 - bytes - 180 * 1024 * 1024;
      const extra = Math.floor(room / (20 * 1024));
      note(`database bytes ${bytes}; extra units that fit ${extra}`);
      if (extra >= 40_000) {
        await addScaleUnits(fx, corpus.snapshotId, 40_000);
        const at50k = await sampleCandidate(scope, embedding, query);
        note(
          `scale execution ms 50k planningP50=${at50k.planningP50.toFixed(2)} execP50=${at50k.executionP50.toFixed(2)} execP95=${at50k.executionP95.toFixed(2)}`,
        );
      } else {
        note("50k does not fit; largest measured corpus is 10000");
      }
    } finally {
      if (farIds.length > 0) {
        await withOwner(async (tx) => {
          await sql`delete from unit_embeddings where unit_id = any(${farIds}::uuid[])`.execute(tx);
          await sql`delete from retrieval_units where id = any(${farIds}::uuid[])`.execute(tx);
        });
      }
      if (snapshotId) await deleteScaleSnapshot(fx, snapshotId);
    }
  }, 900_000);

  it("packs both sides of a visible contradiction and hides the side a listener cannot see", async () => {
    const hidden = `secret-year-${fx.marker}`;
    const made = await seedGrounding(fx, {
      units: [
        { text: "She was born in 1948.", audience: "family", claim: "She was born in 1948." },
        { text: "She was born in 1949.", audience: "family", claim: "She was born in 1949." },
        { text: hidden, audience: "restricted", claim: hidden },
      ],
      edges: [[0, 1], [0, 2]],
    });
    try {
      const left = await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scopeOf(fx), ask("1948"), null));
      const leftIds = left.units.map((unit) => unit.unitId);
      expect(leftIds).toContain(made.unitIds[0]);
      expect(leftIds).toContain(made.unitIds[1]);
      expect(leftIds).not.toContain(made.unitIds[2]);
      expect(left.conflicts.flat()).toContain(made.claimIds[0]);
      expect(left.conflicts.flat()).toContain(made.claimIds[1]);
      expect(left.conflicts.flat()).not.toContain(made.claimIds[2]);
      expect(JSON.stringify(left)).not.toContain(hidden);

      const right = await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scopeOf(fx), ask("1949"), null));
      const rightIds = right.units.map((unit) => unit.unitId);
      expect(rightIds).toContain(made.unitIds[0]);
      expect(rightIds).toContain(made.unitIds[1]);
      expect(JSON.stringify(right)).not.toContain(hidden);
    } finally {
      await deleteGrounding(made);
    }
  }, 120_000);

  it("cuts a restricted claim's sentence from the reloaded segment a listener retrieves", async () => {
    const kept = `teapot-kept-${fx.marker}`;
    const secret = `I sold the house secretly ${fx.marker}.`;
    const text = `The ${kept} stayed on the shelf. ${secret} The garden smells of rain.`;
    const made = await seedGrounding(fx, { units: [{ text, audience: "family" }] });
    try {
      await withOwner(async (tx) => {
        const entityId = (await tx.insertInto("person_entities").values({
          workspace_id: fx.workspaceId, subject_id: fx.subjectId, label: "Restricted subject", audience_id: fx.familyAudienceId,
        }).returning("id").executeTakeFirstOrThrow()).id;
        made.entityIds.push(entityId);
        const claimId = (await tx.insertInto("claims").values({
          workspace_id: fx.workspaceId, subject_id: fx.subjectId, subject_entity_id: entityId, predicate: "sold",
          object_json: { type: "literal", value: "house" }, assertion_kind: "SUBJECT_DIRECT", statement: "Sold the house.",
          audience_id: fx.familyAudienceId, review_state: "RESTRICTED", sensitivity: "NORMAL",
        }).returning("id").executeTakeFirstOrThrow()).id;
        made.claimIds.push(claimId);
        await tx.insertInto("claim_evidence").values({
          workspace_id: fx.workspaceId, claim_id: claimId, segment_id: made.segmentIds[0]!, role: "supports", quote: secret,
        }).execute();
      });
      const pack = await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scopeOf(fx), ask(kept), null));
      expect(pack.units.map((unit) => unit.unitId)).toContain(made.unitIds[0]);
      expect(JSON.stringify(pack)).toContain(kept);
      expect(JSON.stringify(pack)).not.toContain("sold the house secretly");
    } finally {
      await deleteGrounding(made);
    }
  }, 120_000);

  it("keeps Minh Đức and Minh Khang apart in the top 8", async () => {
    const made = await seedGrounding(fx, {
      people: [
        { label: "Minh Đức", alias: "Đức", text: "Minh Đức kept the teapot." },
        { label: "Minh Khang", alias: "Khang", text: "Minh Khang kept the bowl." },
      ],
    });
    try {
      const byName = await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scopeOf(fx), ask("Minh Đức"), null));
      const nameIds = byName.units.slice(0, 8).map((unit) => unit.unitId);
      expect(nameIds).toContain(made.unitIds[0]);
      expect(nameIds).not.toContain(made.unitIds[1]);

      const byNick = await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scopeOf(fx), ask("Đức"), null));
      const nickIds = byNick.units.slice(0, 8).map((unit) => unit.unitId);
      expect(nickIds).toContain(made.unitIds[0]);
      expect(nickIds).not.toContain(made.unitIds[1]);
    } finally {
      await deleteGrounding(made);
    }
  }, 120_000);

  it("recalls 40 Vietnamese tone pairs and drops folded kinship decoys", async () => {
    const pairs = tonePairs();
    expect(pairs).toHaveLength(40);
    const made = await seedGrounding(fx, {
      units: pairs.flatMap(([toned, folded]) => [
        { text: toned, audience: "family" as const },
        { text: folded, audience: "family" as const },
      ]),
    });
    try {
      let hits = 0;
      let falseHits = 0;
      for (let index = 0; index < pairs.length; index += 1) {
        const [toned] = pairs[index]!;
        const pack = await withActor({ accountId: fx.viewerId }, (tx) => retrieve(tx, scopeOf(fx), ask(toned), null));
        const top = pack.units.slice(0, 8).map((unit) => unit.unitId);
        if (top.includes(made.unitIds[index * 2]!)) hits += 1;
        if (top.includes(made.unitIds[index * 2 + 1]!)) falseHits += 1;
      }
      expect(hits / pairs.length).toBeGreaterThanOrEqual(0.95);
      expect(falseHits / pairs.length).toBeLessThanOrEqual(0.02);
      note(`tone pairs recall@8 ${(hits / pairs.length).toFixed(3)} false ${(falseHits / pairs.length).toFixed(3)}`);
    } finally {
      await deleteGrounding(made);
    }
  }, 180_000);

  it("boosts a unit after 1975 and not a unit from 1960", async () => {
    const made = await seedGrounding(fx, {
      units: [
        { text: "river year memory", audience: "family", timeFrom: "1980-01-01", timeTo: "1980-12-31" },
        { text: "river year memory", audience: "family", timeFrom: "1960-01-01", timeTo: "1960-12-31" },
      ],
    });
    try {
      const pack = await withActor({ accountId: fx.viewerId }, (tx) =>
        retrieve(tx, scopeOf(fx), ask("river year memory", "1976-01-01", null), null),
      );
      const later = pack.units.find((unit) => unit.unitId === made.unitIds[0]);
      const earlier = pack.units.find((unit) => unit.unitId === made.unitIds[1]);
      expect(later).toBeTruthy();
      expect(earlier).toBeTruthy();
      expect(later!.score).toBeGreaterThan(earlier!.score);
      expect(pack.units.findIndex((unit) => unit.unitId === made.unitIds[0])).toBeLessThan(
        pack.units.findIndex((unit) => unit.unitId === made.unitIds[1]),
      );
    } finally {
      await deleteGrounding(made);
    }
  }, 120_000);

  it("keeps a cousin claim when the window on the same segment scores lower", async () => {
    const made = await seedGrounding(fx, {
      shared: [
        {
          window: "cousin by the river",
          claim: "cousin kettle story",
          kind: "THIRD_PARTY",
        },
      ],
    });
    try {
      const pack = await withActor({ accountId: fx.viewerId }, (tx) =>
        retrieve(tx, scopeOf(fx), ask("cousin kettle"), null),
      );
      expect(pack.units.map((unit) => unit.unitId)).toContain(made.claimUnitIds[0]);
    } finally {
      await deleteGrounding(made);
    }
  }, 120_000);
});

function ask(raw: string, timeFrom: string | null = null, timeTo: string | null = null): RetrievalQuery {
  return {
    raw,
    normalized: raw.normalize("NFC").toLowerCase(),
    language: "vi",
    terms: raw.normalize("NFC").toLowerCase().split(/\s+/).filter((term) => term.length > 0),
    entities: [],
    timeFrom,
    timeTo,
    negated: false,
  };
}

function tonePairs(): Array<[string, string]> {
  return [
    ["bà", "ba"], ["bá", "ba"], ["bả", "ba"], ["bã", "ba"], ["bạ", "ba"],
    ["má", "ma"], ["mà", "ma"], ["mả", "ma"], ["mã", "ma"], ["mạ", "ma"],
    ["bố", "bo"], ["bó", "bo"], ["bò", "bo"], ["bô", "bo"], ["bồ", "bo"], ["bớ", "bo"],
    ["mẹ", "me"], ["mé", "me"], ["mè", "me"], ["mẻ", "me"], ["mẽ", "me"],
    ["cô", "co"], ["có", "co"], ["cỏ", "co"], ["cọ", "co"], ["cố", "co"],
    ["ông", "ong"], ["ống", "ong"],
    ["chị", "chi"], ["chí", "chi"], ["chỉ", "chi"],
    ["dì", "di"], ["dí", "di"],
    ["nội", "noi"], ["nói", "noi"],
    ["ngoại", "ngoai"],
    ["bác", "bac"],
    ["chú", "chu"],
    ["cậu", "cau"],
    ["mợ", "mo"],
  ];
}

type GroundUnit = {
  text: string;
  audience: "family" | "restricted";
  claim?: string;
  timeFrom?: string;
  timeTo?: string;
};

type GroundSpec = {
  units?: GroundUnit[];
  edges?: Array<[number, number]>;
  people?: Array<{ label: string; alias: string; text: string }>;
  shared?: Array<{ window: string; claim: string; kind: "THIRD_PARTY" | "SUBJECT_DIRECT" }>;
};

type GroundRows = {
  unitIds: string[];
  claimIds: string[];
  claimUnitIds: string[];
  segmentIds: string[];
  assetIds: string[];
  derivativeIds: string[];
  entityIds: string[];
};

async function seedGrounding(fx: Fixture, spec: GroundSpec): Promise<GroundRows> {
  return withOwner(async (tx) => {
    const rows: GroundRows = {
      unitIds: [],
      claimIds: [],
      claimUnitIds: [],
      segmentIds: [],
      assetIds: [],
      derivativeIds: [],
      entityIds: [],
    };
    const assetId = (await tx.insertInto("assets").values({
      workspace_id: fx.workspaceId,
      subject_id: fx.subjectId,
      uploader_id: fx.ownerId,
      kind: "TEXT",
      source_origin: "FIXTURE",
      rights_assertion: "fixture",
      state: "APPROVED",
      audience_id: fx.familyAudienceId,
    }).returning("id").executeTakeFirstOrThrow()).id;
    rows.assetIds.push(assetId);
    const derivativeId = (await tx.insertInto("derivatives").values({
      workspace_id: fx.workspaceId,
      subject_id: fx.subjectId,
      asset_id: assetId,
      kind: "TEXT_EXTRACT",
      pipeline_version: "grounding",
      params_sha256: "grounding",
      status: "COMPLETE",
    }).returning("id").executeTakeFirstOrThrow()).id;
    rows.derivativeIds.push(derivativeId);
    let seq = 1;
    const audienceOf = (name: "family" | "restricted") => (name === "family" ? fx.familyAudienceId : fx.restrictedAudienceId);
    const makeSegment = async (text: string, audienceId: string) => {
      const id = (await tx.insertInto("segments").values({
        workspace_id: fx.workspaceId,
        subject_id: fx.subjectId,
        derivative_id: derivativeId,
        asset_id: assetId,
        seq,
        kind: "PARAGRAPH",
        char_start: 0,
        char_end: text.length,
        native_text: text,
        audience_id: audienceId,
        review_state: "APPROVED",
        authored_by_subject: false,
        attribution_state: "THIRD_PARTY",
      }).returning("id").executeTakeFirstOrThrow()).id;
      seq += 1;
      rows.segmentIds.push(id);
      return id;
    };
    let claimEntity = "";
    const ensureEntity = async (label: string, audienceId: string) => {
      const id = (await tx.insertInto("person_entities").values({
        workspace_id: fx.workspaceId,
        subject_id: fx.subjectId,
        label,
        audience_id: audienceId,
      }).returning("id").executeTakeFirstOrThrow()).id;
      rows.entityIds.push(id);
      return id;
    };
    if ((spec.units ?? []).some((unit) => unit.claim) || (spec.shared ?? []).length > 0) {
      claimEntity = await ensureEntity("Grounding subject", fx.familyAudienceId);
    }
    const makeClaim = async (statement: string, audienceId: string, segmentId: string, kind: string) => {
      const id = (await tx.insertInto("claims").values({
        workspace_id: fx.workspaceId,
        subject_id: fx.subjectId,
        subject_entity_id: claimEntity,
        predicate: "said",
        object_json: { type: "literal", value: statement },
        assertion_kind: kind,
        statement,
        audience_id: audienceId,
        review_state: "APPROVED",
        sensitivity: "NORMAL",
      }).returning("id").executeTakeFirstOrThrow()).id;
      await tx.insertInto("claim_evidence").values({
        workspace_id: fx.workspaceId, claim_id: id, segment_id: segmentId, role: "supports",
      }).execute();
      rows.claimIds.push(id);
      return id;
    };
    const makeUnit = async (
      text: string,
      segmentId: string,
      audienceId: string,
      claimIds: string[],
      kind: "SEGMENT_WINDOW" | "CLAIM",
      timeFrom?: string,
      timeTo?: string,
    ) => {
      const id = (await tx.insertInto("retrieval_units").values({
        workspace_id: fx.workspaceId,
        subject_id: fx.subjectId,
        snapshot_id: fx.pinnedSnapshotId,
        unit_kind: kind,
        source_segment_ids: [segmentId],
        claim_ids: claimIds,
        text,
        language: "vi",
        audience_id: audienceId,
        time_from: timeFrom ?? null,
        time_to: timeTo ?? null,
        authored_by_subject: false,
        state: "ACTIVE",
      }).returning("id").executeTakeFirstOrThrow()).id;
      rows.unitIds.push(id);
      return id;
    };
    for (const unit of spec.units ?? []) {
      const audienceId = audienceOf(unit.audience);
      const segmentId = await makeSegment(unit.text, audienceId);
      const claimId = unit.claim ? await makeClaim(unit.claim, audienceId, segmentId, "SUBJECT_DIRECT") : null;
      await makeUnit(unit.text, segmentId, audienceId, claimId ? [claimId] : [], claimId ? "CLAIM" : "SEGMENT_WINDOW", unit.timeFrom, unit.timeTo);
    }
    for (const [left, right] of spec.edges ?? []) {
      await tx.insertInto("claim_edges").values({
        workspace_id: fx.workspaceId,
        claim_id: rows.claimIds[left]!,
        other_claim_id: rows.claimIds[right]!,
        type: "CONTRADICTS",
        review_state: "APPROVED",
      }).execute();
    }
    for (const person of spec.people ?? []) {
      const entityId = await ensureEntity(person.label, fx.familyAudienceId);
      await tx.insertInto("entity_aliases").values([
        { workspace_id: fx.workspaceId, entity_id: entityId, alias: person.alias, state: "APPROVED" },
        { workspace_id: fx.workspaceId, entity_id: entityId, alias: person.label, state: "APPROVED" },
      ]).execute();
      const segmentId = await makeSegment(person.text, fx.familyAudienceId);
      await makeUnit(person.text, segmentId, fx.familyAudienceId, [], "SEGMENT_WINDOW");
    }
    for (const shared of spec.shared ?? []) {
      const segmentId = await makeSegment(shared.claim, fx.familyAudienceId);
      const claimId = await makeClaim(shared.claim, fx.familyAudienceId, segmentId, shared.kind);
      await makeUnit(shared.window, segmentId, fx.familyAudienceId, [], "SEGMENT_WINDOW");
      rows.claimUnitIds.push(await makeUnit(shared.claim, segmentId, fx.familyAudienceId, [claimId], "CLAIM"));
    }
    return rows;
  });
}

async function deleteGrounding(rows: GroundRows): Promise<void> {
  await withOwner(async (tx) => {
    if (rows.unitIds.length > 0) {
      await sql`delete from unit_embeddings where unit_id = any(${rows.unitIds}::uuid[])`.execute(tx);
      await sql`delete from retrieval_units where id = any(${rows.unitIds}::uuid[])`.execute(tx);
    }
    if (rows.claimIds.length > 0) {
      await sql`delete from claim_edges where claim_id = any(${rows.claimIds}::uuid[]) or other_claim_id = any(${rows.claimIds}::uuid[])`.execute(tx);
      await sql`delete from claim_evidence where claim_id = any(${rows.claimIds}::uuid[])`.execute(tx);
      await sql`delete from claims where id = any(${rows.claimIds}::uuid[])`.execute(tx);
    }
    if (rows.entityIds.length > 0) {
      await sql`delete from entity_aliases where entity_id = any(${rows.entityIds}::uuid[])`.execute(tx);
      await sql`delete from person_entities where id = any(${rows.entityIds}::uuid[])`.execute(tx);
    }
    if (rows.segmentIds.length > 0) await sql`delete from segments where id = any(${rows.segmentIds}::uuid[])`.execute(tx);
    if (rows.derivativeIds.length > 0) await sql`delete from derivatives where id = any(${rows.derivativeIds}::uuid[])`.execute(tx);
    if (rows.assetIds.length > 0) {
      await sql`delete from asset_versions where asset_id = any(${rows.assetIds}::uuid[])`.execute(tx);
      await sql`delete from assets where id = any(${rows.assetIds}::uuid[])`.execute(tx);
    }
  });
}

function planMs(plan: string, label: string): number {
  const match = new RegExp(`${label}: ([0-9.]+) ms`).exec(plan);
  const value = match?.[1];
  if (!value) throw new Error(`plan is missing ${label}`);
  return Number(value);
}

const SAMPLE_WARMUPS = 3;
const SAMPLE_MEASURED = 30;

async function sampleCandidate(
  scope: TurnScope,
  embedding: number[],
  query: RetrievalQuery,
): Promise<{ planningP50: number; executionP50: number; executionP95: number; sample: string }> {
  const planning: number[] = [];
  const execution: number[] = [];
  let sample = "";
  await withActor({ accountId: scope.accountId }, async (tx) => {
    // Every sample after the warm-ups counts. With 30 of them the p95 is not just the single slowest call.
    for (let i = 0; i < SAMPLE_WARMUPS + SAMPLE_MEASURED; i += 1) {
      const plan = await analyzeCandidate(tx, scope, query, embedding);
      if (i < SAMPLE_WARMUPS) continue;
      sample = plan;
      planning.push(planMs(plan, "Planning Time"));
      execution.push(planMs(plan, "Execution Time"));
    }
  });
  planning.sort((a, b) => a - b);
  execution.sort((a, b) => a - b);
  return {
    planningP50: quantile(planning, 0.5),
    executionP50: quantile(execution, 0.5),
    executionP95: quantile(execution, 0.95),
    sample,
  };
}

async function functionHits(
  accountId: string,
  workspaceId: string,
  subjectId: string,
  snapshotId: string,
  query: string,
  vector: string | null,
): Promise<Array<{ unit_id: string; path_name: string }>> {
  return withActor({ accountId }, async (tx) => {
    const result = await sql<{ unit_id: string; path_name: string }>`
      select unit_id, path_name
      from app.retrieve_candidates(
        ${workspaceId}::uuid,
        ${subjectId}::uuid,
        ${snapshotId}::uuid,
        ${EMBEDDING_MODEL_ID},
        ${query},
        ${vector},
        30
      )
    `.execute(tx);
    return result.rows;
  });
}

async function databaseBytes(): Promise<number> {
  return withOwner(async (tx) => {
    const row = await sql<{ bytes: string }>`select pg_database_size(current_database())::bigint as bytes`.execute(tx);
    return Number(row.rows[0]?.bytes ?? 0);
  });
}

function redactPlan(text: string): string {
  return text.replace(/\[[0-9eE+.,\s-]{12,}\]/g, "[…]");
}

/** Notices from the function body, plus owner EXPLAIN of the same three legs when auto_explain is unavailable. */
async function nestedFunctionPlan(scope: TurnScope, embedding: number[], queryText: string): Promise<string> {
  const client = await getPool().connect();
  const notices: string[] = [];
  const onNotice = (msg: { message?: string }) => {
    if (msg.message) notices.push(msg.message);
  };
  client.on("notice", onNotice);
  const literal = `[${embedding.join(",")}]`;
  try {
    await client.query("begin");
    await client.query("load 'auto_explain'");
    await client.query("select set_config('auto_explain.log_min_duration', '0', true)");
    await client.query("select set_config('auto_explain.log_analyze', 'on', true)");
    await client.query("select set_config('auto_explain.log_buffers', 'on', true)");
    await client.query("select set_config('auto_explain.log_nested_statements', 'on', true)");
    await client.query("select set_config('auto_explain.log_level', 'notice', true)");
    await client.query("select set_config('client_min_messages', 'notice', true)");
    await client.query("select set_config('app.account_id', $1, true)", [scope.accountId]);
    await client.query("select set_config('role', 'posthumous_app', true)");
    await client.query(
      "select unit_id from app.retrieve_candidates($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, 30)",
      [scope.workspaceId, scope.subjectId, scope.snapshotId, scope.embeddingModelId, queryText, literal],
    );
    await client.query("rollback");
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* the transaction may already be closed */
    }
    const message = error instanceof Error ? error.message : "nested plan failed";
    notices.push(message.split("\n")[0] ?? message);
  } finally {
    client.off("notice", onNotice);
  }
  const plans: string[] = [...notices];
  try {
    await client.query("begin");
    const fts = await client.query(
      `explain (analyze, buffers)
       select u.id
       from retrieval_units u
       where u.workspace_id = $1 and u.subject_id = $2 and u.snapshot_id = $3 and u.state = 'ACTIVE'
         and u.search_tsv @@ websearch_to_tsquery('simple', $4)
       order by ts_rank_cd(u.search_tsv, websearch_to_tsquery('simple', $4)) desc
       limit 120`,
      [scope.workspaceId, scope.subjectId, scope.snapshotId, queryText],
    );
    const trgm = await client.query(
      `explain (analyze, buffers)
       select u.id
       from retrieval_units u
       where u.workspace_id = $1 and u.subject_id = $2 and u.snapshot_id = $3 and u.state = 'ACTIVE'
         and app.search_norm(u.text) %> app.search_norm($4)
       order by app.search_norm($4) <<-> app.search_norm(u.text)
       limit 120`,
      [scope.workspaceId, scope.subjectId, scope.snapshotId, queryText],
    );
    await client.query("select set_config('hnsw.iterative_scan', 'relaxed_order', true)");
    await client.query("select set_config('hnsw.ef_search', '100', true)");
    await client.query("select set_config('hnsw.max_scan_tuples', '20000', true)");
    await client.query("select set_config('enable_seqscan', 'off', true)");
    const vec = await client.query(
      `explain (analyze, buffers)
       select e.unit_id
       from unit_embeddings e
       where e.embedding_model_id = $1
         and exists (
           select 1 from retrieval_units s
           where s.id = e.unit_id and s.workspace_id = e.workspace_id
             and s.snapshot_id = $2 and s.state = 'ACTIVE'
         )
       order by e.embedding::halfvec(2048) <=> $3::halfvec(2048)
       limit 120`,
      [scope.embeddingModelId, scope.snapshotId, literal],
    );
    await client.query("select set_config('enable_seqscan', 'on', true)");
    for (const result of [fts, trgm, vec]) {
      for (const row of result.rows as Array<{ "QUERY PLAN": string }>) plans.push(row["QUERY PLAN"]);
    }
    await client.query("rollback");
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* the transaction may already be closed */
    }
    const message = error instanceof Error ? error.message : "owner plan failed";
    plans.push(message.split("\n")[0] ?? message);
  } finally {
    client.release();
  }
  return redactPlan(plans.join("\n"));
}
