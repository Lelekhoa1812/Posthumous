import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256NfcHex } from "../../src/scope";
import type { PassageEmbedder } from "../../src/embedder";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const enabled = Boolean(testUrl) && testUrl !== process.env.NEON_POSTGRES_URL;
if (enabled && testUrl) {
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const MODEL = "nim-nemotron-3.5-embed-8b-2048";
const DIMS = 2048;

describe.skipIf(!enabled)("answer index copy-forward and tombstone", () => {
  let db: typeof import("@posthumous/db");
  let memory: typeof import("../../src/index");
  let owner = "";
  let workspaceId = "";

  beforeAll(async () => {
    db = await import("@posthumous/db");
    memory = await import("../../src/index");
    const { migrate } = await import("@posthumous/db/migrate");
    await migrate({ log: () => {} });
    const run = randomUUID().slice(0, 8);
    owner = await db.resolveAccount({
      issuer: "fixture",
      sub: `scope-${run}-owner`,
      email: `scope-${run}@example.test`,
      name: "Scope owner",
    });
    workspaceId = await db.withActor({ accountId: owner }, async (tx) =>
      (await db.sql<{ id: string }>`select app.create_workspace(${`Scope ${run}`}) as id`.execute(tx)).rows[0]!.id);
  }, 180_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  async function subject(): Promise<string> {
    return db.withActor({ accountId: owner }, async (tx) =>
      (await tx.insertInto("subjects").values({
        workspace_id: workspaceId,
        display_name: `Scope ${randomUUID().slice(0, 8)}`,
        is_fixture: true,
        owner_account_id: owner,
      }).returning("id").executeTakeFirstOrThrow()).id);
  }

  async function approvedSegment(subjectId: string, text: string): Promise<string> {
    return db.withActor({ accountId: owner }, async (tx) => {
      const assetId = (await tx.insertInto("assets").values({
        workspace_id: workspaceId, subject_id: subjectId, uploader_id: owner, kind: "TEXT",
        rights_assertion: "fixture", state: "APPROVED", source_origin: "FIXTURE",
      }).returning("id").executeTakeFirstOrThrow()).id;
      const derivativeId = (await tx.insertInto("derivatives").values({
        workspace_id: workspaceId, subject_id: subjectId, asset_id: assetId, kind: "TEXT_EXTRACT",
        pipeline_version: "scope", params_sha256: "scope",
      }).returning("id").executeTakeFirstOrThrow()).id;
      return (await tx.insertInto("segments").values({
        workspace_id: workspaceId, subject_id: subjectId, derivative_id: derivativeId, asset_id: assetId,
        seq: 0, kind: "PARAGRAPH", native_text: text, review_state: "APPROVED", authored_by_subject: true,
      }).returning("id").executeTakeFirstOrThrow()).id;
    });
  }

  it("copies a matching vector and embeds only the new text", async () => {
    const subjectId = await subject();
    const copied = "The river was wide.";
    const fresh = "The hill was steep.";
    await approvedSegment(subjectId, copied);
    await approvedSegment(subjectId, fresh);
    const prior = Array.from({ length: DIMS }, (_, index) => (index === 0 ? 0.5 : 0));
    await db.withOwner(async (tx) => {
      const snapshotId = (await tx.insertInto("snapshots").values({
        workspace_id: workspaceId, subject_id: subjectId, version: 1, policy_version: "scope",
        embedding_model_id: MODEL, status: "RETIRED",
      }).returning("id").executeTakeFirstOrThrow()).id;
      const unitId = (await tx.insertInto("retrieval_units").values({
        workspace_id: workspaceId, subject_id: subjectId, snapshot_id: snapshotId, unit_kind: "SEGMENT_WINDOW",
        source_segment_ids: [randomUUID()], text: copied, sensitivity: "NORMAL", state: "ACTIVE",
        text_sha256: Buffer.from(sha256NfcHex(copied), "hex"),
      }).returning("id").executeTakeFirstOrThrow()).id;
      await db.sql`
        insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
        values (${workspaceId}, ${unitId}, ${MODEL}, ${`[${prior.join(",")}]`}::vector)
      `.execute(tx);
    });

    const calls: string[][] = [];
    const embed: PassageEmbedder = async function embedFixture(inputs) {
      calls.push([...inputs]);
      return inputs.map(() => Array.from({ length: DIMS }, (_, index) => (index === 0 ? 0.2 : 0)));
    };
    const built = await memory.buildSnapshot({ workspaceId, subjectId }, subjectId, { embed, embeddingModelId: MODEL });
    expect(built.integrity.ok).toBe(true);
    expect(built.units).toBe(2);
    expect(built.embeddingCopyHits).toBe(1);
    expect(built.embedded).toBe(1);
    expect(calls).toEqual([[fresh]]);

    const stored = await db.withOwner((tx) => db.sql<{ text: string; embedding: string }>`
      select u.text, e.embedding::text as embedding
      from retrieval_units u
      join unit_embeddings e on e.unit_id = u.id
      where u.snapshot_id = ${built.snapshotId}::uuid
    `.execute(tx));
    const byText = new Map(stored.rows.map((row) => [row.text, Number(row.embedding.replace("[", "").split(",")[0])]));
    expect(byText.get(copied)).toBeCloseTo(0.5);
    expect(byText.get(fresh)).toBeCloseTo(0.2);
  }, 120_000);

  it("tombstones units and windows that hold a restricted claim and bumps the epoch", async () => {
    const subjectId = await subject();
    const supportSegment = await approvedSegment(subjectId, "She lived in Hue.");
    const claimId = await db.withActor({ accountId: owner }, async (tx) => {
      const entityId = (await tx.insertInto("person_entities").values({
        workspace_id: workspaceId, subject_id: subjectId, label: "Subject", is_subject_self: true,
      }).returning("id").executeTakeFirstOrThrow()).id;
      const id = (await tx.insertInto("claims").values({
        workspace_id: workspaceId, subject_id: subjectId, subject_entity_id: entityId, predicate: "lived_in",
        object_json: { type: "literal", value: "Hue" }, assertion_kind: "THIRD_PARTY",
        statement: "She lived in Hue.", review_state: "APPROVED", sensitivity: "NORMAL",
      }).returning("id").executeTakeFirstOrThrow()).id;
      await tx.insertInto("claim_evidence").values({
        workspace_id: workspaceId, claim_id: id, segment_id: supportSegment, role: "supports", quote: "She lived in Hue.",
      }).execute();
      return id;
    });
    const otherClaim = randomUUID();
    const snapshotId = await db.withOwner(async (tx) =>
      (await tx.insertInto("snapshots").values({
        workspace_id: workspaceId, subject_id: subjectId, version: 1, policy_version: "scope", status: "PUBLISHED",
      }).returning("id").executeTakeFirstOrThrow()).id);
    const insert = (claimIds: string[], kind: "CLAIM" | "SEGMENT_WINDOW", segmentIds: string[] = [randomUUID()]) => db.withOwner((tx) =>
      tx.insertInto("retrieval_units").values({
        workspace_id: workspaceId, subject_id: subjectId, snapshot_id: snapshotId, unit_kind: kind,
        source_segment_ids: segmentIds, claim_ids: claimIds, text: claimIds[0] ?? "window",
        sensitivity: "NORMAL", state: "ACTIVE",
      }).returning("id").executeTakeFirstOrThrow());
    const cited = await insert([claimId], "CLAIM", [supportSegment]);
    const other = await insert([otherClaim], "CLAIM");
    const holding = await insert([], "SEGMENT_WINDOW", [supportSegment, randomUUID()]);
    const window = await insert([], "SEGMENT_WINDOW");

    await expect(memory.restrictClaim(randomUUID(), { workspaceId, subjectId, claimId })).rejects.toThrow(/claim_not_found/);
    const viewer = await db.resolveAccount({
      issuer: "fixture", sub: `scope-${randomUUID().slice(0, 8)}`, email: null, name: "viewer",
    });
    await db.withActor({ accountId: owner }, (tx) => tx.insertInto("memberships").values({
      workspace_id: workspaceId, account_id: viewer, subject_id: subjectId, role: "VIEWER", granted_by: owner,
    }).execute());
    await expect(memory.restrictClaim(viewer, { workspaceId, subjectId, claimId })).rejects.toThrow(/claim_not_found|role_insufficient/);
    const before = Number((await db.withOwner((tx) =>
      tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow())).policy_epoch);

    const result = await memory.restrictClaim(owner, { workspaceId, subjectId, claimId });
    expect(result.reviewState).toBe("RESTRICTED");
    expect(result.tombstoned).toBe(2);
    expect(result.policyEpoch).toBe(before + 1);

    const states = await db.withOwner((tx) =>
      tx.selectFrom("retrieval_units").select(["id", "state"]).where("snapshot_id", "=", snapshotId).execute());
    const stateOf = new Map(states.map((row) => [row.id, row.state]));
    expect(stateOf.get(cited.id)).toBe("TOMBSTONED");
    expect(stateOf.get(holding.id)).toBe("TOMBSTONED");
    expect(stateOf.get(other.id)).toBe("ACTIVE");
    expect(stateOf.get(window.id)).toBe("ACTIVE");
    const claim = await db.withOwner((tx) =>
      tx.selectFrom("claims").select("review_state").where("id", "=", claimId).executeTakeFirstOrThrow());
    expect(claim.review_state).toBe("RESTRICTED");
  }, 120_000);

  it("rebuilds and publishes a window without the restricted sentence", async () => {
    const subjectId = await subject();
    const secret = "I never told Minh I sold the house.";
    const text = `We planted the lemon tree. ${secret} The garden smells of rain.`;
    const segmentId = await approvedSegment(subjectId, text);
    // Listeners only see audience-scoped material.
    const audienceId = await db.withOwner(async (tx) => {
      const id = (await tx.insertInto("audiences").values({ workspace_id: workspaceId, subject_id: subjectId, name: "family" })
        .returning("id").executeTakeFirstOrThrow()).id;
      await db.sql`update segments set audience_id = ${id}::uuid where id = ${segmentId}::uuid`.execute(tx);
      return id;
    });
    const claimId = await db.withActor({ accountId: owner }, async (tx) => {
      const entityId = (await tx.insertInto("person_entities").values({
        workspace_id: workspaceId, subject_id: subjectId, label: "Subject", is_subject_self: true,
      }).returning("id").executeTakeFirstOrThrow()).id;
      const id = (await tx.insertInto("claims").values({
        workspace_id: workspaceId, subject_id: subjectId, subject_entity_id: entityId, predicate: "sold",
        object_json: { type: "literal", value: "house" }, assertion_kind: "SUBJECT_DIRECT",
        statement: "The subject sold the house.", review_state: "APPROVED", sensitivity: "NORMAL",
      }).returning("id").executeTakeFirstOrThrow()).id;
      await tx.insertInto("claim_evidence").values({
        workspace_id: workspaceId, claim_id: id, segment_id: segmentId, role: "supports", quote: secret,
        quote_char_start: text.indexOf(secret), quote_char_end: text.indexOf(secret) + secret.length,
      }).execute();
      return id;
    });
    await memory.restrictClaim(owner, { workspaceId, subjectId, claimId });
    const embed: PassageEmbedder = async function embedFixture(inputs) {
      return inputs.map(() => Array.from({ length: DIMS }, (_, index) => (index === 0 ? 0.3 : 0)));
    };
    const built = await memory.buildSnapshot({ workspaceId, subjectId }, subjectId, { embed, embeddingModelId: MODEL });
    expect(built.integrity.ok).toBe(true);
    await memory.publishSnapshot(owner, built.snapshotId);

    const viewer = await db.resolveAccount({ issuer: "fixture", sub: `scope-${randomUUID().slice(0, 8)}`, email: null, name: "listener" });
    await db.withActor({ accountId: owner }, async (tx) => {
      await tx.insertInto("memberships").values({
        workspace_id: workspaceId, account_id: viewer, subject_id: subjectId, role: "VIEWER", granted_by: owner,
      }).execute();
      await tx.insertInto("audience_members").values({ audience_id: audienceId, workspace_id: workspaceId, account_id: viewer }).execute();
      await tx.insertInto("grants").values({
        workspace_id: workspaceId, subject_id: subjectId, grantee_account_id: viewer, action: "MEMORIAL_TEXT", granted_by: owner,
      }).execute();
    });
    const seen = await db.withActor({ accountId: viewer }, (tx) =>
      tx.selectFrom("retrieval_units").select("text").where("snapshot_id", "=", built.snapshotId).execute());
    const joined = seen.map((row) => row.text).join(" | ");
    expect(joined).toContain("We planted the lemon tree.");
    expect(joined).not.toContain("sold the house");
    const quotes = await db.withActor({ accountId: viewer }, (tx) => db.sql<{ quote: string }>`
      select quote from app.restricted_quotes(${workspaceId}::uuid, ${subjectId}::uuid, array[${segmentId}::uuid])
    `.execute(tx));
    expect(quotes.rows.map((row) => row.quote)).toEqual([secret]);
    // Playback learns where the restricted words are, even when the caller cannot read the claim.
    const ranges = await db.withActor({ accountId: viewer }, (tx) => db.sql<{ start_ms: string | null; end_ms: string | null }>`
      select start_ms, end_ms from app.restricted_audio(
        ${workspaceId}::uuid, ${subjectId}::uuid, (select asset_id from segments where id = ${segmentId}::uuid))
    `.execute(tx));
    expect(ranges.rows).toHaveLength(1);
    // The style profile takes no phrases from a segment that holds restricted words.
    const persona = await memory.buildPersonaVersion({ workspaceId, subjectId }, { subjectId, locale: "en-AU", relationshipScope: null });
    expect(persona.evidenceManifest).toEqual([]);
  }, 180_000);
});
