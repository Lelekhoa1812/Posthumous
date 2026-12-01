import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RetrievalQuery, TurnScope } from "../../src/types";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
delete process.env.NEON_POSTGRES_URL_DIRECT;
process.env.NEON_POSTGRES_URL = testUrl;

const { createRetrieveFixture, deleteRetrieveFixture, fakeEmbedding, EMBEDDING_MODEL_ID } = await import("../helpers/retrieve-fixture");
const { explainRetrieval, retrieve } = await import("../../src/index");
const { closeDb, sql, withActor, withOwner } = await import("@posthumous/db");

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
    if (fx) await deleteRetrieveFixture(fx);
    await closeDb();
  });

  function forbid(ids: string[]) {
    expect(ids).not.toContain(fx.restrictedUnitId);
    expect(ids).not.toContain(fx.otherSnapshotUnitId);
    expect(ids).not.toContain(fx.otherTenantUnitId);
  }

  it("keeps restricted, unpinned and other-tenant units out of every path", async () => {
    const trace = { candidates: { fts: [], trigram: [], vector: [] }, hiddenSegmentDrops: 0, vectorMode: "skipped" as const, authorizedUnitCount: 0 };
    const pack = await withActor({ accountId: fx.viewerId }, (tx) =>
      retrieve(tx, scopeOf(fx), hueQuery(), fakeEmbedding(1), { trace }),
    );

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

  it("runs the HNSW statement without returning a hidden unit", async () => {
    const trace = { candidates: { fts: [], trigram: [], vector: [] }, hiddenSegmentDrops: 0, vectorMode: "skipped" as const, authorizedUnitCount: 0 };
    await withActor({ accountId: fx.viewerId }, (tx) =>
      retrieve(tx, scopeOf(fx), hueQuery(), fakeEmbedding(1), { exactVectorLimit: 0, trace }),
    );
    expect(trace.vectorMode).toBe("hnsw");
    expect(trace.candidates.vector).toContain(fx.familyWindowId);
    forbid(trace.candidates.vector);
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
    console.info(`EXPLAIN natural fts:\n${redact(plans.natural.fts)}`);
    console.info(`EXPLAIN natural trigram:\n${redact(plans.natural.trigram)}`);
    console.info(`EXPLAIN natural vector:\n${redact(plans.natural.vector)}`);
    console.info(`EXPLAIN index fts:\n${redact(plans.index.fts)}`);
    console.info(`EXPLAIN index trigram:\n${redact(plans.index.trigram)}`);
    console.info(`EXPLAIN index vector exact:\n${redact(plans.index.vectorExact)}`);
    console.info(`EXPLAIN index vector hnsw:\n${redact(plans.index.vectorHnsw)}`);
    expect(plans.natural.fts.length).toBeGreaterThan(0);
    expect(plans.natural.trigram.length).toBeGreaterThan(0);
    expect(plans.natural.vector.length).toBeGreaterThan(0);
    expect(plans.index.vectorHnsw.length).toBeGreaterThan(0);
  });

  it("reports p50 and p95 over 30 runs, network included", async () => {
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
    console.info(line);
    expect(p50).toBeGreaterThan(0);
    expect(p95).toBeGreaterThanOrEqual(p50);
    expect(p95).toBeLessThan(15_000);
  }, 300_000);
});
