import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, resolveAccount, sql, withActor, withJob, withOwner } = await import("../../src/index");
const { migrate } = await import("../../src/migrate");

const run = randomUUID().slice(0, 8);
const ident = (name: string) => ({ issuer: "fixture", sub: `${run}-${name}`, email: `${name}-${run}@example.test`, name });

let owner: string;
let listener: string;
let ws: string;
let subj: string;
let audience: string;
let entityId: string;
let claimA: string;
let claimB: string;
let claimC: string;
let edgeId: string;

beforeAll(async () => {
  await migrate({ log: () => {} });
  owner = await resolveAccount(ident("owner"));
  listener = await resolveAccount(ident("listener"));
  ws = await withActor({ accountId: owner }, async (tx) =>
    (await sql<{ id: string }>`select app.create_workspace(${`Graph writes ${run}`}) as id`.execute(tx)).rows[0]!.id);

  await withActor({ accountId: owner }, async (tx) => {
    subj = (await tx.insertInto("subjects").values({
      workspace_id: ws, display_name: `Graph writes ${run}`, is_fixture: true, owner_account_id: owner,
    }).returning("id").executeTakeFirstOrThrow()).id;
    audience = (await tx.insertInto("audiences").values({
      workspace_id: ws, subject_id: subj, name: `family ${run}`,
    }).returning("id").executeTakeFirstOrThrow()).id;
    await tx.insertInto("memberships").values({
      workspace_id: ws, account_id: listener, subject_id: subj, role: "VIEWER", granted_by: owner,
    }).execute();
    await tx.insertInto("audience_members").values({
      audience_id: audience, workspace_id: ws, account_id: listener,
    }).execute();
    entityId = (await tx.insertInto("person_entities").values({
      workspace_id: ws, subject_id: subj, label: "Subject", is_subject_self: true, audience_id: audience,
    }).returning("id").executeTakeFirstOrThrow()).id;
    const claim = async (statement: string) => (await tx.insertInto("claims").values({
      workspace_id: ws, subject_id: subj, subject_entity_id: entityId, predicate: "born_in",
      object_json: { type: "literal", value: statement }, assertion_kind: "SUBJECT_DIRECT",
      statement, audience_id: audience, review_state: "APPROVED", sensitivity: "NORMAL",
    }).returning("id").executeTakeFirstOrThrow()).id;
    claimA = await claim(`born 1948 ${run}`);
    claimB = await claim(`born 1949 ${run}`);
    claimC = await claim(`born 1950 ${run}`);
    edgeId = (await tx.insertInto("claim_edges").values({
      workspace_id: ws, claim_id: claimA, other_claim_id: claimB, type: "CONTRADICTS", review_state: "APPROVED",
      rationale: `edge ${run}`,
    }).returning("id").executeTakeFirstOrThrow()).id;
    await tx.insertInto("entity_aliases").values({
      workspace_id: ws, entity_id: entityId, alias: `Nan ${run}`, state: "APPROVED",
    }).execute();
  });
});

afterAll(async () => {
  if (!ws) {
    await closeDb();
    return;
  }
  await withOwner(async (tx) => {
    const owned = await sql<{ id: string }>`
      select id from workspaces where id = ${ws} or name like 'Graph writes %'
    `.execute(tx);
    const ids = owned.rows.map((row) => row.id);
    if (ids.length === 0) return;
    await sql`delete from claim_edges where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from entity_aliases where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from claims where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from person_entities where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from audience_members where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from grants where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from invitations where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from audiences where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from memberships where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from subjects where workspace_id = any(${ids}::uuid[])`.execute(tx);
    await sql`delete from workspaces where id = any(${ids}::uuid[])`.execute(tx);
  });
  await closeDb();
});

describe("graph table writes", () => {
  it("lets a listener read an edge and an alias, and blocks insert, update and delete", async () => {
    await withActor({ accountId: listener }, async (tx) => {
      const edges = await tx.selectFrom("claim_edges").select("id").where("id", "=", edgeId).execute();
      const aliases = await tx.selectFrom("entity_aliases").select("alias").where("entity_id", "=", entityId).execute();
      expect(edges).toHaveLength(1);
      expect(aliases.map((row) => row.alias)).toContain(`Nan ${run}`);
    });

    await expect(withActor({ accountId: listener }, (tx) => tx.insertInto("claim_edges").values({
      workspace_id: ws, claim_id: claimA, other_claim_id: claimC, type: "SUPPORTS", review_state: "APPROVED",
    }).execute())).rejects.toThrow(/row-level security/i);
    await expect(withActor({ accountId: listener }, (tx) => tx.insertInto("entity_aliases").values({
      workspace_id: ws, entity_id: entityId, alias: `Nope ${run}`, state: "APPROVED",
    }).execute())).rejects.toThrow(/row-level security/i);

    await withActor({ accountId: listener }, async (tx) => {
      const updatedEdge = await tx.updateTable("claim_edges").set({ rationale: "listener" }).where("id", "=", edgeId).executeTakeFirst();
      const updatedAlias = await tx.updateTable("entity_aliases").set({ state: "REJECTED" }).where("entity_id", "=", entityId).where("alias", "=", `Nan ${run}`).executeTakeFirst();
      const deletedEdge = await tx.deleteFrom("claim_edges").where("id", "=", edgeId).executeTakeFirst();
      const deletedAlias = await tx.deleteFrom("entity_aliases").where("entity_id", "=", entityId).where("alias", "=", `Nan ${run}`).executeTakeFirst();
      expect(Number(updatedEdge.numUpdatedRows)).toBe(0);
      expect(Number(updatedAlias.numUpdatedRows)).toBe(0);
      expect(Number(deletedEdge.numDeletedRows)).toBe(0);
      expect(Number(deletedAlias.numDeletedRows)).toBe(0);
    });
  });

  it("lets a steward update and delete, and lets the worker insert", async () => {
    await withActor({ accountId: owner }, async (tx) => {
      const updated = await tx.updateTable("claim_edges").set({ rationale: "steward" }).where("id", "=", edgeId).executeTakeFirst();
      expect(Number(updated.numUpdatedRows)).toBe(1);
      const alias = await tx.insertInto("entity_aliases").values({
        workspace_id: ws, entity_id: entityId, alias: `Steward ${run}`, state: "APPROVED",
      }).executeTakeFirst();
      expect(Number(alias.numInsertedOrUpdatedRows ?? 1)).toBeGreaterThan(0);
      const removed = await tx.deleteFrom("entity_aliases").where("entity_id", "=", entityId).where("alias", "=", `Steward ${run}`).executeTakeFirst();
      expect(Number(removed.numDeletedRows)).toBe(1);
    });

    await withJob({ workspaceId: ws, subjectId: subj }, async (tx) => {
      await tx.insertInto("claim_edges").values({
        workspace_id: ws, claim_id: claimB, other_claim_id: claimC, type: "SUPPORTS", review_state: "APPROVED",
      }).execute();
      await tx.insertInto("entity_aliases").values({
        workspace_id: ws, entity_id: entityId, alias: `Worker ${run}`, state: "APPROVED",
      }).execute();
      const edges = await tx.selectFrom("claim_edges").select("id").where("claim_id", "=", claimB).where("other_claim_id", "=", claimC).execute();
      const aliases = await tx.selectFrom("entity_aliases").select("alias").where("alias", "=", `Worker ${run}`).execute();
      expect(edges).toHaveLength(1);
      expect(aliases).toHaveLength(1);
      await tx.deleteFrom("claim_edges").where("claim_id", "=", claimB).where("other_claim_id", "=", claimC).execute();
      await tx.deleteFrom("entity_aliases").where("entity_id", "=", entityId).where("alias", "=", `Worker ${run}`).execute();
    });
  });
});
