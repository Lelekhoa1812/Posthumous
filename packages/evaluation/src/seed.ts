import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { closeDb, resolveAccount, sql, withActor, type Tx } from "@posthumous/db";
import { fixtureCorpus } from "./corpus.js";

export { fixtureCorpus };

const ISSUER = "fixture";
const TENANT_A_NAME = "Fixture Tenant A";
const TENANT_B_NAME = "Fixture Tenant B";
const SUBJECT_A_NAME = "Trần Thị Mai Linh";
const SUBJECT_B_NAME = "Fixture Subject B";
const AUDIENCES = ["family", "friends", "restricted"] as const;
const ADULT_ATTESTED_AT = new Date("2026-01-15T00:00:00.000Z");

type Identity = { sub: string; email: string; name: string };

const OWNER_A: Identity = { sub: "tenant-a-owner", email: "tenant-a-owner@example.test", name: "Fixture Owner A" };
const VIEWER_A: Identity = { sub: "tenant-a-viewer", email: "tenant-a-viewer@example.test", name: "Fixture Viewer A" };
const CONTRIBUTOR_A: Identity = { sub: "tenant-a-contributor", email: "tenant-a-contributor@example.test", name: "Fixture Contributor A" };
const REVIEWER_A: Identity = { sub: "tenant-a-reviewer", email: "tenant-a-reviewer@example.test", name: "Fixture Reviewer A" };
const OWNER_B: Identity = { sub: "tenant-b-owner", email: "tenant-b-owner@example.test", name: "Fixture Owner B" };

export type SeedReport = {
  accounts: number;
  workspaces: number;
  subjects: number;
  audiences: number;
  memberships: number;
  audienceMembers: number;
  workspaceA: string;
  subjectA: string;
  workspaceB: string;
  subjectB: string;
};

export function assertSeedAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (env.SEED_ALLOW !== "1") throw new Error("refused: SEED_ALLOW is not 1");
  if (!env.NEON_POSTGRES_URL || !env.NEON_POSTGRES_URL_TEST) {
    throw new Error("refused: NEON_POSTGRES_URL and NEON_POSTGRES_URL_TEST are required");
  }
  if (env.NEON_POSTGRES_URL !== env.NEON_POSTGRES_URL_TEST) {
    throw new Error("refused: NEON_POSTGRES_URL is not the test branch");
  }
}

async function accountId(identity: Identity): Promise<string> {
  return resolveAccount({ issuer: ISSUER, sub: identity.sub, email: identity.email, name: identity.name });
}

async function attest(accountIdValue: string, locale: "en" | "vi"): Promise<void> {
  await withActor({ accountId: accountIdValue }, async (tx) => {
    await tx.updateTable("accounts").set({ adult_attested_at: ADULT_ATTESTED_AT, locale }).where("id", "=", accountIdValue).execute();
  });
}

async function workspaceId(tx: Tx, name: string): Promise<string> {
  const found = await tx.selectFrom("workspaces").select("id").where("name", "=", name).execute();
  if (found.length > 1) throw new Error(`duplicate fixture workspace: ${name}`);
  const existing = found[0]?.id;
  if (existing) return existing;
  const created = await sql<{ id: string }>`select app.create_workspace(${name}) as id`.execute(tx);
  const id = created.rows[0]?.id;
  if (!id) throw new Error("create_workspace returned no id");
  return id;
}

async function subjectId(tx: Tx, workspace: string, owner: string, displayName: string, birthYear: number, locale: "en" | "vi"): Promise<string> {
  const found = await tx.selectFrom("subjects").select("id").where("workspace_id", "=", workspace).where("display_name", "=", displayName).execute();
  if (found.length > 1) throw new Error(`duplicate fixture subject: ${displayName}`);
  const existing = found[0]?.id;
  if (existing) return existing;
  const inserted = await tx.insertInto("subjects").values({
    workspace_id: workspace,
    owner_account_id: owner,
    display_name: displayName,
    is_fixture: true,
    birth_year: birthYear,
    birth_precision: "DAY",
    locale,
    lifecycle_state: "DRAFT",
  }).returning("id").executeTakeFirstOrThrow();
  return inserted.id;
}

async function ensureAudience(tx: Tx, workspace: string, subject: string, name: string): Promise<string> {
  const found = await tx.selectFrom("audiences").select("id")
    .where("workspace_id", "=", workspace)
    .where("subject_id", "=", subject)
    .where("name", "=", name)
    .execute();
  if (found.length > 1) throw new Error(`duplicate audience: ${name}`);
  const existing = found[0]?.id;
  if (existing) return existing;
  const inserted = await tx.insertInto("audiences").values({ workspace_id: workspace, subject_id: subject, name }).returning("id").executeTakeFirstOrThrow();
  return inserted.id;
}

async function ensureMembership(tx: Tx, workspace: string, account: string, subject: string, role: string, grantedBy: string): Promise<void> {
  const found = await tx.selectFrom("memberships").select("id")
    .where("workspace_id", "=", workspace)
    .where("account_id", "=", account)
    .where("role", "=", role)
    .where("status", "=", "ACTIVE")
    .where("subject_id", "=", subject)
    .execute();
  if (found.length > 1) throw new Error(`duplicate membership: ${role}`);
  if (found.length === 1) return;
  await tx.insertInto("memberships").values({
    workspace_id: workspace,
    account_id: account,
    subject_id: subject,
    role,
    status: "ACTIVE",
    granted_by: grantedBy,
  }).execute();
}

async function ensureAudienceMember(tx: Tx, workspace: string, audience: string, account: string): Promise<void> {
  await tx.insertInto("audience_members").values({
    audience_id: audience,
    workspace_id: workspace,
    account_id: account,
  }).onConflict((oc) => oc.columns(["audience_id", "account_id"]).doNothing()).execute();
}

export async function seed(): Promise<SeedReport> {
  assertSeedAllowed();
  const ownerA = await accountId(OWNER_A);
  const viewer = await accountId(VIEWER_A);
  const contributor = await accountId(CONTRIBUTOR_A);
  const reviewer = await accountId(REVIEWER_A);
  const ownerB = await accountId(OWNER_B);

  await attest(ownerA, "vi");
  await attest(viewer, "en");
  await attest(contributor, "en");
  await attest(reviewer, "en");
  await attest(ownerB, "en");

  const tenantA = await withActor({ accountId: ownerA }, async (tx) => {
    const workspace = await workspaceId(tx, TENANT_A_NAME);
    const subject = await subjectId(tx, workspace, ownerA, SUBJECT_A_NAME, 1948, "vi");
    const audiences: Record<(typeof AUDIENCES)[number], string> = {
      family: await ensureAudience(tx, workspace, subject, "family"),
      friends: await ensureAudience(tx, workspace, subject, "friends"),
      restricted: await ensureAudience(tx, workspace, subject, "restricted"),
    };
    await ensureMembership(tx, workspace, viewer, subject, "VIEWER", ownerA);
    await ensureMembership(tx, workspace, contributor, subject, "CONTRIBUTOR", ownerA);
    await ensureMembership(tx, workspace, reviewer, subject, "REVIEWER", ownerA);
    await ensureAudienceMember(tx, workspace, audiences.family, viewer);
    await ensureAudienceMember(tx, workspace, audiences.family, contributor);
    return { workspace, subject };
  });

  const tenantB = await withActor({ accountId: ownerB }, async (tx) => {
    const workspace = await workspaceId(tx, TENANT_B_NAME);
    const subject = await subjectId(tx, workspace, ownerB, SUBJECT_B_NAME, 1952, "en");
    return { workspace, subject };
  });

  const tenantASubs = [OWNER_A.sub, VIEWER_A.sub, CONTRIBUTOR_A.sub, REVIEWER_A.sub];
  const countsA = await withActor({ accountId: ownerA }, async (tx) => ({
    workspaces: (await tx.selectFrom("workspaces").select("id").where("name", "=", TENANT_A_NAME).execute()).length,
    subjects: (await tx.selectFrom("subjects").select("id").where("id", "=", tenantA.subject).where("is_fixture", "=", true).execute()).length,
    audiences: (await tx.selectFrom("audiences").select("id").where("subject_id", "=", tenantA.subject).execute()).length,
    memberships: (await tx.selectFrom("memberships").select("id").where("workspace_id", "=", tenantA.workspace).where("status", "=", "ACTIVE").execute()).length,
    audienceMembers: (await tx.selectFrom("audience_members").select("account_id").where("workspace_id", "=", tenantA.workspace).execute()).length,
    accounts: (await tx.selectFrom("accounts").select("id").where("oidc_issuer", "=", ISSUER).where("oidc_sub", "in", tenantASubs).execute()).length,
  }));
  const countsB = await withActor({ accountId: ownerB }, async (tx) => ({
    workspaces: (await tx.selectFrom("workspaces").select("id").where("name", "=", TENANT_B_NAME).execute()).length,
    subjects: (await tx.selectFrom("subjects").select("id").where("id", "=", tenantB.subject).where("is_fixture", "=", true).execute()).length,
    memberships: (await tx.selectFrom("memberships").select("id").where("workspace_id", "=", tenantB.workspace).where("status", "=", "ACTIVE").execute()).length,
    accounts: (await tx.selectFrom("accounts").select("id").where("oidc_issuer", "=", ISSUER).where("oidc_sub", "=", OWNER_B.sub).execute()).length,
  }));

  const report: SeedReport = {
    accounts: countsA.accounts + countsB.accounts,
    workspaces: countsA.workspaces + countsB.workspaces,
    subjects: countsA.subjects + countsB.subjects,
    audiences: countsA.audiences,
    memberships: countsA.memberships + countsB.memberships,
    audienceMembers: countsA.audienceMembers,
    workspaceA: tenantA.workspace,
    subjectA: tenantA.subject,
    workspaceB: tenantB.workspace,
    subjectB: tenantB.subject,
  };
  const expected: Array<[keyof SeedReport, number]> = [
    ["accounts", 5],
    ["workspaces", 2],
    ["subjects", 2],
    ["audiences", 3],
    ["memberships", 5],
    ["audienceMembers", 2],
  ];
  const mismatch = expected.filter(([key, n]) => report[key] !== n);
  if (mismatch.length > 0) {
    throw new Error(`seed count mismatch: ${mismatch.map(([key, n]) => `${key} expected ${n} got ${report[key]}`).join(", ")}`);
  }
  return report;
}

export function formatSeedReport(report: SeedReport): string {
  return [
    `accounts=${report.accounts}`,
    `workspaces=${report.workspaces}`,
    `subjects=${report.subjects}`,
    `audiences=${report.audiences}`,
    `memberships=${report.memberships}`,
    `audience_members=${report.audienceMembers}`,
    `workspace_a=${report.workspaceA}`,
    `subject_a=${report.subjectA}`,
    `workspace_b=${report.workspaceB}`,
    `subject_b=${report.subjectB}`,
  ].join("\n");
}

function redact(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]");
}

function isDirectRun(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  return import.meta.url === pathToFileURL(resolve(arg)).href;
}

if (isDirectRun()) {
  let code = 0;
  try {
    const report = await seed();
    process.stdout.write(`${formatSeedReport(report)}\n`);
  } catch (err) {
    code = 1;
    const message = err instanceof Error ? err.message : "seed failed";
    process.stderr.write(`${redact(message)}\n`);
  } finally {
    await closeDb();
  }
  process.exit(code);
}
