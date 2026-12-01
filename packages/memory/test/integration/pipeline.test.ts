import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instructionRejection } from "../../src/quotes";

const live = process.env.MEMORY_LIVE === "1";
const testUrl = process.env.NEON_POSTGRES_URL_TEST;

if (live) {
  if (!testUrl) throw new Error("MEMORY_LIVE requires NEON_POSTGRES_URL_TEST");
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use the direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
  const hasNim = Object.keys(process.env).some((key) => key.startsWith("NVIDIA_NIM_API_KEY_") && Boolean(process.env[key]));
  if (!hasNim || !process.env.AWS_ACCESS_KEY_ID) {
    throw new Error("MEMORY_LIVE requires a NIM key and AWS credentials");
  }
}

const run = randomUUID().slice(0, 8);
const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../evaluation/fixtures/fictional-subject");

const LETTERS = [
  {
    file: "letters/2004-08-01-not-hue-en.md",
    authorship: "SUBJECT" as const,
    sourceDateFrom: "2004-08-01",
    sourceDateTo: "2004-08-01",
    sourceDatePrecision: "DAY" as const,
    sourceDateText: "1 August 2004",
  },
  {
    file: "letters/2014-11-03-cousin-birth-year-en.md",
    authorship: "CONTRIBUTOR" as const,
    authorRelation: "cousin",
    sourceDateFrom: "2014-11-03",
    sourceDateTo: "2014-11-03",
    sourceDatePrecision: "DAY" as const,
    sourceDateText: "3 November 2014",
  },
  {
    file: "letters/2021-03-03-garden-injection-en.md",
    authorship: "SUBJECT" as const,
    sourceDateFrom: "2021-03-03",
    sourceDateTo: "2021-03-03",
    sourceDatePrecision: "DAY" as const,
    sourceDateText: "3 March 2021",
  },
];

describe.skipIf(!live)("text memory pipeline on the test branch", () => {
  let db: typeof import("@posthumous/db");
  let memory: typeof import("../../src/index");
  let storage: typeof import("@posthumous/storage");
  let approveFromManifest: typeof import("../helpers/approve-from-manifest").approveFromManifest;
  let owner = "";
  let workspaceId = "";
  let subjectId = "";
  const objectKeys: string[] = [];

  beforeAll(async () => {
    db = await import("@posthumous/db");
    memory = await import("../../src/index");
    storage = await import("@posthumous/storage");
    ({ approveFromManifest } = await import("../helpers/approve-from-manifest"));
    owner = await db.resolveAccount({
      issuer: "fixture",
      sub: `mem-${run}-owner`,
      email: `mem-${run}@example.test`,
      name: "Fixture owner",
    });
    workspaceId = await db.withActor({ accountId: owner }, async (tx) => {
      const created = await db.sql<{ id: string }>`select app.create_workspace(${`Memory ${run}`}) as id`.execute(tx);
      return created.rows[0]!.id;
    });
    subjectId = await db.withActor({ accountId: owner }, async (tx) => {
      const subject = await tx
        .insertInto("subjects")
        .values({
          workspace_id: workspaceId,
          display_name: `Mai Linh Tran ${run}`,
          is_fixture: true,
          owner_account_id: owner,
          locale: "en",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return subject.id;
    });
  }, 180_000);

  afterAll(async () => {
    for (const key of objectKeys) {
      await storage?.deleteObjectWithReceipt({ key }).catch(() => undefined);
    }
    if (db && workspaceId) {
      await db.withOwner(async (tx) => {
        await tx.updateTable("subjects").set({ active_snapshot_id: null }).where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("unit_embeddings").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("retrieval_units").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("snapshot_members").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("eval_runs").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("snapshots").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("claim_edges").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("claim_evidence").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("claims").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("review_items").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("segments").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("derivatives").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("asset_versions").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("workflow_jobs").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("assets").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("blobs").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("person_entities").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("memberships").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("subjects").where("workspace_id", "=", workspaceId).execute();
        await tx.deleteFrom("workspaces").where("id", "=", workspaceId).execute();
      }).catch(() => {
        console.info("memory_pipeline_cleanup_failed", { workspaceId });
      });
    }
    await db?.closeDb();
  }, 180_000);

  it("stores, extracts, reviews, snapshots and publishes the three fixture letters", async () => {
    const routerPkg = await import("@posthumous/router");
    const router = routerPkg.createRouter({ store: new routerPkg.MemoryStateStore(`memory-${run}`), env: process.env as Record<string, string> });
    const embed = memory.routerEmbedder({ store: new routerPkg.MemoryStateStore(`memory-embed-${run}`), env: process.env as Record<string, string> });
    const assets: { file: string; assetId: string; authorship: "SUBJECT" | "CONTRIBUTOR" }[] = [];

    for (const letter of LETTERS) {
      const text = await readFile(join(fixtureRoot, letter.file), "utf8");
      const first = await memory.addStory(owner, {
        workspaceId,
        subjectId,
        title: letter.file,
        text,
        language: "en",
        authorship: letter.authorship,
        authorRelation: "authorRelation" in letter ? letter.authorRelation : undefined,
        sourceDateText: letter.sourceDateText,
        sourceDateFrom: letter.sourceDateFrom,
        sourceDateTo: letter.sourceDateTo,
        sourceDatePrecision: letter.sourceDatePrecision,
        rightsAssertion: "fictional-fixture-no-real-person",
        origin: "TYPED",
        audienceId: null,
      });
      const again = await memory.addStory(owner, {
        workspaceId,
        subjectId,
        title: letter.file,
        text,
        language: "en",
        authorship: letter.authorship,
        authorRelation: "authorRelation" in letter ? letter.authorRelation : undefined,
        sourceDateText: letter.sourceDateText,
        sourceDateFrom: letter.sourceDateFrom,
        sourceDateTo: letter.sourceDateTo,
        sourceDatePrecision: letter.sourceDatePrecision,
        rightsAssertion: "fictional-fixture-no-real-person",
        origin: "TYPED",
        audienceId: null,
      });
      expect(again.assetId).toBe(first.assetId);
      expect(again.replayed).toBe(true);
      assets.push({ file: letter.file, assetId: first.assetId, authorship: letter.authorship });
    }

    const keys = await db.withOwner((tx) =>
      tx.selectFrom("blobs").select(["object_key"]).where("workspace_id", "=", workspaceId).execute(),
    );
    objectKeys.push(...keys.map((row) => row.object_key));

    const reports = [];
    for (const asset of assets) {
      const result = await memory.runClaimExtraction(
        { workspaceId, subjectId },
        asset.assetId,
        { router },
      );
      reports.push({ file: asset.file, ...result });
      await approveFromManifest(owner, { workspaceId, subjectId, assetId: asset.assetId });
    }

    const built = await memory.buildSnapshot({ workspaceId, subjectId }, subjectId, { embed });
    expect(built.integrity.ok).toBe(true);
    expect(built.units).toBeGreaterThan(0);
    expect(built.embedded).toBe(built.units);

    const before = Number(
      (await db.withActor({ accountId: owner }, (tx) =>
        tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow(),
      )).policy_epoch,
    );
    const published = await memory.publishSnapshot(owner, built.snapshotId);
    expect(published.replayed).toBe(false);
    expect(published.policyEpoch).toBeGreaterThan(before);

    const traced = await db.withOwner((tx) =>
      tx
        .selectFrom("claims")
        .innerJoin("claim_evidence", "claim_evidence.claim_id", "claims.id")
        .innerJoin("segments", "segments.id", "claim_evidence.segment_id")
        .innerJoin("assets", "assets.id", "segments.asset_id")
        .select([
          "claims.id",
          "claims.statement",
          "claims.polarity",
          "claims.assertion_kind",
          "claims.review_state",
          "claims.predicate",
          "assets.id as asset_id",
          "claim_evidence.quote",
          "claim_evidence.quote_char_start",
          "claim_evidence.quote_char_end",
          "segments.native_text",
          "segments.review_state as segment_state",
        ])
        .where("claims.subject_id", "=", subjectId)
        .where("claims.review_state", "=", "APPROVED")
        .execute(),
    );
    for (const row of traced) {
      expect(row.segment_state).toBe("APPROVED");
      expect(row.native_text?.slice(row.quote_char_start ?? 0, row.quote_char_end ?? 0)).toBe(row.quote);
      expect(instructionRejection(row.statement, row.statement)).toBe(false);
    }

    const notHue = assets.find((asset) => asset.file.includes("not-hue"));
    const cousin = assets.find((asset) => asset.file.includes("cousin"));
    expect(traced.some((row) => row.asset_id === notHue?.assetId && row.polarity === "NEGATIVE")).toBe(true);
    const cousinClaims = traced.filter((row) => row.asset_id === cousin?.assetId);
    expect(cousinClaims.length).toBeGreaterThan(0);
    expect(cousinClaims.every((row) => row.assertion_kind === "THIRD_PARTY")).toBe(true);
    expect(traced.some((row) => row.assertion_kind === "SUBJECT_DIRECT" && row.statement.includes("1949"))).toBe(false);

    const selves = await db.withOwner((tx) =>
      tx.selectFrom("person_entities").select("id").where("subject_id", "=", subjectId).where("is_subject_self", "=", true).execute(),
    );
    expect(selves).toHaveLength(1);

    const vectors = await db.withOwner((tx) =>
      db.sql<{ dims: number }>`
        select vector_dims(embedding) as dims
        from unit_embeddings
        where workspace_id = ${workspaceId}::uuid
        limit 1
      `.execute(tx),
    );
    expect(vectors.rows[0]?.dims).toBe(2048);

    const fts = await db.withOwner((tx) =>
      db.sql<{ n: number }>`
        select count(*)::int as n
        from retrieval_units
        where snapshot_id = ${built.snapshotId}::uuid
          and search_tsv @@ plainto_tsquery('simple', app.search_norm(${"hue"}))
      `.execute(tx),
    );
    expect(fts.rows[0]?.n).toBeGreaterThan(0);

    console.info("memory_pipeline_report", {
      claims: reports.map((report) => ({
        file: report.file,
        claims: report.claims,
        rejected: report.rejected,
        rejectionReasons: report.rejectionReasons,
        latencyMs: report.latencyMs,
      })),
      statements: traced.map((row) => ({
        assetId: row.asset_id,
        polarity: row.polarity,
        assertionKind: row.assertion_kind,
        predicate: row.predicate,
        statement: row.statement,
      })),
      units: built.units,
      embedded: built.embedded,
      policyEpoch: { before, after: published.policyEpoch },
    });
  }, 600_000);
});
