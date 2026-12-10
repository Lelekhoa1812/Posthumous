import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, resolveAccount, sql, withActor, withJob, withOwner } = await import("../../src/index");
const { migrate } = await import("../../src/migrate");

const PROBE = "rls-0018-probe";
const DIMS = 64;
const run = randomUUID().slice(0, 8);
const ident = (name: string) => ({ issuer: "fixture", sub: `${run}-${name}`, email: `${name}-${run}@example.test`, name });

function vector(first: number): string {
  return `[${Array.from({ length: DIMS }, (_, index) => (index === 0 ? first : 0)).join(",")}]`;
}

let owner: string;
let kin: string;
let other: string;
let revoked: string;
let ws: string;
let subj: string;
let family: string;
let friends: string;
let normalId: string;
let restrictedId: string;
let highId: string;
let segmentId: string;
let hiddenRationale: string;

beforeAll(async () => {
  await migrate({ log: () => {} });
  owner = await resolveAccount(ident("owner"));
  kin = await resolveAccount(ident("kin"));
  other = await resolveAccount(ident("other"));
  revoked = await resolveAccount(ident("revoked"));

  ws = await withActor({ accountId: owner }, async (tx) =>
    (await sql<{ id: string }>`select app.create_workspace(${`RLS ${run}`}) as id`.execute(tx)).rows[0]!.id);

  await withActor({ accountId: owner }, async (tx) => {
    subj = (await tx.insertInto("subjects").values({
      workspace_id: ws, display_name: "Answer index", is_fixture: true, owner_account_id: owner,
    }).returning("id").executeTakeFirstOrThrow()).id;
    family = (await tx.insertInto("audiences").values({ workspace_id: ws, subject_id: subj, name: `family ${run}` }).returning("id").executeTakeFirstOrThrow()).id;
    friends = (await tx.insertInto("audiences").values({ workspace_id: ws, subject_id: subj, name: `friends ${run}` }).returning("id").executeTakeFirstOrThrow()).id;
    for (const accountId of [kin, other, revoked]) {
      await tx.insertInto("memberships").values({
        workspace_id: ws, account_id: accountId, subject_id: subj, role: "VIEWER", granted_by: owner,
      }).execute();
    }
    await tx.insertInto("audience_members").values([
      { audience_id: family, workspace_id: ws, account_id: kin },
      { audience_id: family, workspace_id: ws, account_id: revoked },
      { audience_id: family, workspace_id: ws, account_id: other },
      { audience_id: friends, workspace_id: ws, account_id: other },
    ]).execute();
    await tx.insertInto("grants").values([
      { workspace_id: ws, subject_id: subj, grantee_account_id: kin, action: "MEMORIAL_TEXT", audience_id: family, granted_by: owner },
      { workspace_id: ws, subject_id: subj, grantee_account_id: revoked, action: "MEMORIAL_VOICE", audience_id: family, granted_by: owner },
      { workspace_id: ws, subject_id: subj, grantee_account_id: other, action: "MEMORIAL_TEXT", audience_id: friends, granted_by: owner },
    ]).execute();

    const asset = (await tx.insertInto("assets").values({
      workspace_id: ws, subject_id: subj, uploader_id: owner, kind: "TEXT", rights_assertion: "owner",
      state: "APPROVED", audience_id: family, source_origin: "FIXTURE",
    }).returning("id").executeTakeFirstOrThrow()).id;
    const derivative = (await tx.insertInto("derivatives").values({
      workspace_id: ws, subject_id: subj, asset_id: asset, kind: "TEXT_EXTRACT",
      pipeline_version: "rls-0018", params_sha256: "rls-0018",
    }).returning("id").executeTakeFirstOrThrow()).id;
    segmentId = (await tx.insertInto("segments").values({
      workspace_id: ws, subject_id: subj, derivative_id: derivative, asset_id: asset, seq: 1,
      kind: "PARAGRAPH", native_text: `story ${run}`, audience_id: family, review_state: "APPROVED",
    }).returning("id").executeTakeFirstOrThrow()).id;

    const entity = (await tx.insertInto("person_entities").values({
      workspace_id: ws, subject_id: subj, label: "Subject", is_subject_self: true, audience_id: family,
    }).returning("id").executeTakeFirstOrThrow()).id;
    const hiddenEntity = (await tx.insertInto("person_entities").values({
      workspace_id: ws, subject_id: subj, label: "Spouse", audience_id: friends,
    }).returning("id").executeTakeFirstOrThrow()).id;
    const claim = async (audienceId: string, statement: string) => (await tx.insertInto("claims").values({
      workspace_id: ws, subject_id: subj, subject_entity_id: entity, predicate: "born_in",
      object_json: { type: "literal", value: statement }, assertion_kind: "SUBJECT_DIRECT",
      statement, audience_id: audienceId, review_state: "APPROVED", sensitivity: "NORMAL",
    }).returning("id").executeTakeFirstOrThrow()).id;
    const visibleA = await claim(family, `visible a ${run}`);
    const visibleB = await claim(family, `visible b ${run}`);
    const hidden = await claim(friends, `hidden ${run}`);
    hiddenRationale = `hidden edge ${run}`;
    await tx.insertInto("claim_edges").values([
      { workspace_id: ws, claim_id: visibleA, other_claim_id: visibleB, type: "CONTRADICTS", review_state: "APPROVED" },
      { workspace_id: ws, claim_id: visibleA, other_claim_id: hidden, type: "CONTRADICTS", review_state: "APPROVED", rationale: hiddenRationale },
    ]).execute();
    await tx.insertInto("entity_aliases").values([
      { workspace_id: ws, entity_id: entity, alias: `Nan ${run}`, state: "APPROVED" },
      { workspace_id: ws, entity_id: hiddenEntity, alias: `Secret ${run}`, state: "APPROVED" },
    ]).execute();
  });

  const snapshot = await withOwner(async (tx) => {
    await sql`
      insert into embedding_models (id, provider, model, dimensions, distance, revision)
      values (${PROBE}, 'test', 'probe', ${DIMS}, 'cosine', '0018')
      on conflict (id) do nothing
    `.execute(tx);
    return (await tx.insertInto("snapshots").values({
      workspace_id: ws, subject_id: subj, version: 1, policy_version: "rls-0018", status: "PUBLISHED",
    }).returning("id").executeTakeFirstOrThrow()).id;
  });

  const insertUnit = async (sensitivity: string, audienceId: string) => withOwner(async (tx) =>
    (await tx.insertInto("retrieval_units").values({
      workspace_id: ws, subject_id: subj, snapshot_id: snapshot, unit_kind: "SEGMENT_WINDOW",
      source_segment_ids: [randomUUID()], claim_ids: [], text: `${sensitivity} ${run}`, language: "en",
      audience_id: audienceId, sensitivity, state: "ACTIVE",
    }).returning("id").executeTakeFirstOrThrow()).id);

  normalId = await insertUnit("NORMAL", family);
  restrictedId = await insertUnit("RESTRICTED", family);
  highId = await insertUnit("HIGH_RISK", family);
  await withOwner(async (tx) => {
    await sql`
      insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
      values
        (${ws}, ${normalId}, ${PROBE}, ${vector(0)}::vector),
        (${ws}, ${restrictedId}, ${PROBE}, ${vector(1)}::vector),
        (${ws}, ${highId}, ${PROBE}, ${vector(0.2)}::vector)
    `.execute(tx);
  });
}, 120_000);

afterAll(async () => {
  await closeDb();
});

async function unitIds(accountId: string): Promise<string[]> {
  return withActor({ accountId }, async (tx) =>
    (await tx.selectFrom("retrieval_units").select("id").where("workspace_id", "=", ws).execute()).map((row) => row.id));
}

describe("answer index RLS", () => {
  it("applies migration 0018 and records at most one migration bump per subject", async () => {
    // The bump rows exist only for subjects present when 0018 ran, so a freshly branched database has none; the test
    // checks that the migration is applied and never bumped a subject twice, not that the branch held old data.
    const applied = await withOwner((tx) => sql<{ n: number }>`
      select count(*)::int as n from public.schema_migrations where name like '0018%'
    `.execute(tx));
    expect(applied.rows[0]?.n).toBe(1);
    const dup = await withOwner((tx) => sql<{ n: number }>`
      select count(*)::int as n from (
        select aggregate_id as subject from outbox
        where event_type = 'policy_epoch.bumped' and payload ->> 'reason' = 'migration_0018'
        group by 1 having count(*) > 1
      ) d
    `.execute(tx));
    expect(dup.rows[0]?.n).toBe(0);
  });

  it("shows a listener the active normal unit when the audience and the grant are live", async () => {
    const ids = await unitIds(kin);
    expect(ids).toContain(normalId);
    expect(ids).not.toContain(restrictedId);
    expect(ids).not.toContain(highId);
  });

  it("hides restricted and high risk units from the listener and shows them to the owner", async () => {
    const ownerIds = await unitIds(owner);
    expect(ownerIds).toEqual(expect.arrayContaining([normalId, restrictedId, highId]));
    expect(await unitIds(kin)).not.toEqual(expect.arrayContaining([restrictedId, highId]));
  });

  it("shows nothing when the grant is for another audience", async () => {
    expect(await unitIds(other)).toHaveLength(0);
  });

  it("drops units and embeddings after the memorial grant is revoked and keeps the story", async () => {
    expect(await unitIds(revoked)).toContain(normalId);
    await withActor({ accountId: owner }, (tx) =>
      tx.updateTable("grants").set({ revoked_at: new Date() })
        .where("grantee_account_id", "=", revoked).where("subject_id", "=", subj).execute());
    expect(await unitIds(revoked)).toHaveLength(0);
    const embeddings = await withActor({ accountId: revoked }, (tx) =>
      tx.selectFrom("unit_embeddings").select("unit_id").where("workspace_id", "=", ws).execute());
    expect(embeddings).toHaveLength(0);
    const story = await withActor({ accountId: revoked }, (tx) =>
      tx.selectFrom("segments").select("native_text").where("id", "=", segmentId).execute());
    expect(story.map((row) => row.native_text)).toEqual([`story ${run}`]);
  });

  it("does not return a hidden unit from nearest-neighbour order", async () => {
    const query = vector(1);
    const read = (accountId: string) => withActor({ accountId }, (tx) => sql<{ unit_id: string }>`
      select e.unit_id::text as unit_id
      from unit_embeddings e
      where e.embedding_model_id = ${PROBE} and e.workspace_id = ${ws}::uuid
      order by e.embedding <=> ${query}::vector
      limit 5
    `.execute(tx));
    const listener = (await read(kin)).rows.map((row) => row.unit_id);
    expect(listener).not.toContain(restrictedId);
    expect(listener).not.toContain(highId);
    expect(listener).toContain(normalId);
    const steward = (await read(owner)).rows.map((row) => row.unit_id);
    expect(steward[0]).toBe(restrictedId);
    expect(steward).toEqual(expect.arrayContaining([restrictedId, highId, normalId]));
  });

  it("hides a claim edge when one endpoint claim is hidden", async () => {
    const listener = await withActor({ accountId: kin }, (tx) =>
      tx.selectFrom("claim_edges").select(["rationale"]).where("workspace_id", "=", ws).execute());
    expect(listener).toHaveLength(1);
    expect(listener.some((row) => row.rationale === hiddenRationale)).toBe(false);
    const steward = await withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("claim_edges").select("id").where("workspace_id", "=", ws).execute());
    expect(steward).toHaveLength(2);
  });

  it("shows an alias only when the parent entity is visible", async () => {
    const listener = await withActor({ accountId: kin }, (tx) =>
      tx.selectFrom("entity_aliases").select("alias").where("workspace_id", "=", ws).execute());
    expect(listener.map((row) => row.alias)).toEqual([`Nan ${run}`]);
    const steward = await withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("entity_aliases").select("alias").where("workspace_id", "=", ws).execute());
    expect(steward.map((row) => row.alias).sort()).toEqual([`Nan ${run}`, `Secret ${run}`].sort());
  });

  it("lists every audience to the owner and only the listener's audiences to the listener", async () => {
    const listener = await withActor({ accountId: kin }, (tx) =>
      tx.selectFrom("audiences").select("name").where("subject_id", "=", subj).execute());
    expect(listener.map((row) => row.name)).toEqual([`family ${run}`]);
    const steward = await withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("audiences").select("name").where("subject_id", "=", subj).execute());
    expect(steward.map((row) => row.name).sort()).toEqual([`family ${run}`, `friends ${run}`].sort());
  });

  it("lets a subject job read a restricted unit the listener cannot see", async () => {
    await withJob({ workspaceId: ws, subjectId: subj }, async (tx) => {
      expect(await tx.selectFrom("retrieval_units").select("id").where("id", "=", restrictedId).execute()).toHaveLength(1);
      expect(await tx.selectFrom("unit_embeddings").select("unit_id").where("unit_id", "=", restrictedId).execute()).toHaveLength(1);
    });
  });

  it("lets a steward tombstone units that cite a claim and refuses direct updates", async () => {
    const cited = randomUUID();
    const unitId = await withOwner(async (tx) => {
      const snapshotId = (await tx.selectFrom("retrieval_units").select("snapshot_id").where("id", "=", normalId).executeTakeFirstOrThrow()).snapshot_id;
      return (await tx.insertInto("retrieval_units").values({
        workspace_id: ws, subject_id: subj, snapshot_id: snapshotId, unit_kind: "CLAIM",
        source_segment_ids: [randomUUID()], claim_ids: [cited], text: `cites ${run}`, language: "en",
        audience_id: family, sensitivity: "NORMAL", state: "ACTIVE",
      }).returning("id").executeTakeFirstOrThrow()).id;
    });
    const tombstone = (accountId: string) => withActor({ accountId }, async (tx) =>
      Number((await sql<{ n: number }>`select app.tombstone_answer_units(${ws}::uuid, ${subj}::uuid, ${[cited]}::uuid[], false) as n`.execute(tx)).rows[0]!.n));

    await expect(tombstone(kin)).rejects.toThrow(/steward role/);
    await expect(withActor({ accountId: kin }, (tx) =>
      tx.updateTable("retrieval_units").set({ state: "TOMBSTONED" }).where("id", "=", normalId).execute())).rejects.toThrow(/permission denied/);
    await expect(withActor({ accountId: owner }, (tx) =>
      tx.updateTable("retrieval_units").set({ state: "TOMBSTONED" }).where("id", "=", normalId).execute())).rejects.toThrow(/permission denied/);
    await expect(withActor({ accountId: owner }, (tx) =>
      tx.updateTable("retrieval_units").set({ text: "rewritten" }).where("id", "=", highId).execute())).rejects.toThrow(/permission denied/);

    expect(await tombstone(owner)).toBe(1);
    expect(await tombstone(owner)).toBe(0);
    const state = await withOwner((tx) => tx.selectFrom("retrieval_units").select("state").where("id", "=", unitId).executeTakeFirstOrThrow());
    expect(state.state).toBe("TOMBSTONED");
    const ownerView = await withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("retrieval_units").select("id").where("id", "=", unitId).execute());
    expect(ownerView).toHaveLength(0);
    const normal = await withOwner((tx) => tx.selectFrom("retrieval_units").select("state").where("id", "=", normalId).executeTakeFirstOrThrow());
    expect(normal.state).toBe("ACTIVE");
  });
});
