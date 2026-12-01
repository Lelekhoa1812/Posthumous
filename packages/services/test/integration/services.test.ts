import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST ?? process.env.NEON_POSTGRES_URL;
const runIntegration = !(process.env.CI && !testUrl);

const setupEnv = () => {
  if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
};

if (runIntegration) setupEnv();

const run = randomUUID().slice(0, 8);

describe.skipIf(!runIntegration)("services governance integration", () => {
  let closeDb: () => Promise<void>;
  let withOwner: typeof import("@posthumous/db").withOwner;
  let services: typeof import("../../src/index.js");
  let fixtureAccount: typeof import("./helpers.js").fixtureAccount;
  let fixtureIdent: typeof import("./helpers.js").fixtureIdent;
  let attestAdult: typeof import("./helpers.js").attestAdult;
  let stepUpNow: typeof import("./helpers.js").stepUpNow;
  let idemKey: typeof import("./helpers.js").idemKey;
  let withOwnerTxn: typeof import("./helpers.js").withOwnerTxn;

  let owner: string;
  let executor: string;
  let viewer: string;
  let invitee: string;
  let ownerB: string;
  let reviewer1: string;
  let reviewer2: string;
  let subjectAcct: string;

  let workspaceId: string;
  let subjectId: string;

  beforeAll(async () => {
    const helpers = await import("./helpers.js");
    fixtureAccount = helpers.fixtureAccount;
    fixtureIdent = helpers.fixtureIdent;
    attestAdult = helpers.attestAdult;
    stepUpNow = helpers.stepUpNow;
    idemKey = helpers.idemKey;
    withOwnerTxn = helpers.withOwnerTxn;
    const db = await import("@posthumous/db");
    closeDb = db.closeDb;
    withOwner = db.withOwner;
    services = await import("../../src/index.js");
    owner = await fixtureAccount(fixtureIdent("owner", run));
    executor = await fixtureAccount(fixtureIdent("executor", run));
    viewer = await fixtureAccount(fixtureIdent("viewer", run));
    invitee = await fixtureAccount(fixtureIdent("invitee", run));
    ownerB = await fixtureAccount(fixtureIdent("ownerB", run));
    reviewer1 = await fixtureAccount(fixtureIdent("rev1", run));
    reviewer2 = await fixtureAccount(fixtureIdent("rev2", run));
    subjectAcct = await fixtureAccount(fixtureIdent("subject", run));

    for (const id of [owner, executor, viewer, invitee, ownerB, reviewer1, reviewer2, subjectAcct]) {
      await attestAdult(id);
    }

    const ws = await services.createWorkspace({ accountId: owner }, { name: `Svc ${run}` });
    workspaceId = ws.id;
    const subj = await services.createSubject({ accountId: owner }, { workspaceId, displayName: "Fixture", locale: "en" });
    subjectId = subj.id;

    await withActorMemberships();
    await withOwnerTxn((tx) =>
      tx.updateTable("subjects").set({ owner_account_id: subjectAcct }).where("id", "=", subjectId).execute(),
    );
  }, 180_000);

  async function withActorMemberships() {
    const { withActor } = await import("@posthumous/db");
    await withActor({ accountId: owner }, async (tx) => {
      await tx
        .insertInto("memberships")
        .values([
          { workspace_id: workspaceId, account_id: subjectAcct, subject_id: subjectId, role: "SUBJECT", granted_by: owner, status: "ACTIVE" },
          { workspace_id: workspaceId, account_id: executor, subject_id: subjectId, role: "EXECUTOR", granted_by: owner, status: "ACTIVE" },
          { workspace_id: workspaceId, account_id: viewer, subject_id: subjectId, role: "VIEWER", granted_by: owner, status: "ACTIVE" },
        ])
        .execute();
    });
    await withOwnerTxn((tx) =>
      tx
        .insertInto("memberships")
        .values([
          { workspace_id: workspaceId, account_id: reviewer1, subject_id: subjectId, role: "TRUST_OPERATOR", granted_by: owner, status: "ACTIVE" },
          { workspace_id: workspaceId, account_id: reviewer2, subject_id: subjectId, role: "TRUST_OPERATOR", granted_by: owner, status: "ACTIVE" },
        ])
        .execute(),
    );
  }

  afterAll(async () => {
    await closeDb?.();
  });

  const epochOf = async (id: string) =>
    Number(
      (
        await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", id).executeTakeFirstOrThrow())
      ).policy_epoch,
    );

  it("runs workspace → subject → invite → accept → grant → revoke with audit and epoch", async () => {
    const inv = await services.createInvitation(
      { accountId: owner },
      { subjectId, role: "VIEWER", expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
    );
    expect(inv.token).toBeDefined();

    const accepted = await services.acceptInvitation({ accountId: invitee }, { token: inv.token! });
    expect(accepted.subjectId).toBe(subjectId);

    const e0 = await epochOf(subjectId);
    const grant = await services.createGrant(
      { accountId: owner },
      { subjectId, granteeAccountId: invitee, action: "ARCHIVE_VIEW" },
      { stepUp: stepUpNow() },
    );
    expect(grant.id).toBeDefined();

    await services.revokeGrant(
      { accountId: owner },
      { subjectId, grantId: grant.id },
      { stepUp: stepUpNow() },
    );
    expect(await epochOf(subjectId)).toBeGreaterThan(e0);

    const audits = await withOwner((tx) =>
      tx
        .selectFrom("audit_events")
        .select(["action", "result"])
        .where("workspace_id", "=", workspaceId)
        .where("result", "=", "OK")
        .execute(),
    );
    expect(audits.some((a) => a.action === "grant.create")).toBe(true);
    expect(audits.some((a) => a.action === "grant.revoke")).toBe(true);
  });

  it("denies executor inviting executor with DENY audit", async () => {
    await expect(
      services.createInvitation(
        { accountId: executor },
        { subjectId, role: "EXECUTOR", expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/forbidden|conflict|invalid/) });

    const deny = await withOwner((tx) =>
      tx
        .selectFrom("audit_events")
        .select(["result", "reason_code"])
        .where("workspace_id", "=", workspaceId)
        .where("result", "=", "DENY")
        .orderBy("occurred_at", "desc")
        .limit(5)
        .execute(),
    );
    expect(deny.length).toBeGreaterThan(0);
  });

  it("returns not_found for cross-tenant subject read", async () => {
    await expect(services.getSubject({ accountId: ownerB }, { subjectId })).rejects.toMatchObject({ code: "not_found" });
  });

  it("replays idempotent grant create once", async () => {
    const key = idemKey();
    const body = { subjectId, granteeAccountId: viewer, action: "MEMORIAL_TEXT" as const };
    const first = await services.createGrant({ accountId: owner }, body, { idempotencyKey: key, stepUp: stepUpNow() });
    const second = await services.createGrant({ accountId: owner }, body, { idempotencyKey: key, stepUp: stepUpNow() });
    expect(second.id).toBe(first.id);
    const count = await withOwner((tx) =>
      tx
        .selectFrom("grants")
        .selectAll()
        .where("subject_id", "=", subjectId)
        .where("grantee_account_id", "=", viewer)
        .where("action", "=", "MEMORIAL_TEXT")
        .execute(),
    );
    expect(count).toHaveLength(1);
  });

  it("rejects idempotency hash mismatch", async () => {
    const key = idemKey();
    await services.createGrant(
      { accountId: owner },
      { subjectId, granteeAccountId: viewer, action: "EXPORT" },
      { idempotencyKey: key, stepUp: stepUpNow() },
    );
    await expect(
      services.createGrant(
        { accountId: owner },
        { subjectId, granteeAccountId: viewer, action: "ARCHIVE_VIEW" },
        { idempotencyKey: key, stepUp: stepUpNow() },
      ),
    ).rejects.toMatchObject({ code: "idempotency_mismatch" });
  });

  it("serializes five concurrent duplicate createGrant calls", async () => {
    const key = idemKey();
    const body = { subjectId, granteeAccountId: invitee, action: "ORIGINAL_MEDIA" as const };
    const opts = { idempotencyKey: key, stepUp: stepUpNow() };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => services.createGrant({ accountId: owner }, body, opts)),
    );
    const ids = new Set(results.map((r) => r.id));
    expect(ids.size).toBe(1);
    const count = await withOwner((tx) =>
      tx.selectFrom("grants").selectAll().where("subject_id", "=", subjectId).where("action", "=", "ORIGINAL_MEDIA").execute(),
    );
    expect(count).toHaveLength(1);
  });

  it("folds consent revoke into consent_state", async () => {
    await services.recordConsentEvent(
      { accountId: subjectAcct },
      { subjectId, purpose: "posthumous_text", version: 1, decision: "PENDING", policyVersion: "pilot-2026-12" },
    );
    await services.recordConsentEvent(
      { accountId: subjectAcct },
      { subjectId, purpose: "posthumous_text", version: 1, decision: "REVOKED", policyVersion: "pilot-2026-12" },
    );
    const state = await services.getConsentState({ accountId: owner }, { subjectId });
    expect(state.items.find((i) => i.purpose === "posthumous_text")).toMatchObject({ state: "REVOKED", version: 1 });
  });

  it("enforces authority case quorum", async () => {
    for (const purpose of ["posthumous_text", "archive"] as const) {
      for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
        await services.recordConsentEvent(
          { accountId: subjectAcct },
          { subjectId, purpose, version: 2, decision, policyVersion: "pilot-2026-12" },
        );
      }
    }
    const step = () => ({ stepUp: stepUpNow() });
    await expect(services.transitionSubject({ accountId: owner }, { subjectId, event: "enroll" }, step())).rejects.toMatchObject({
      code: "forbidden",
    });
    for (const event of ["enroll", "start_capture", "mark_review_ready", "seal"] as const) {
      await services.transitionSubject({ accountId: subjectAcct }, { subjectId, event }, step());
    }
    await expect(services.transitionSubject({ accountId: owner }, { subjectId, event: "freeze" }, step())).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(services.transitionSubject({ accountId: subjectAcct }, { subjectId, event: "activate" }, step())).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      services.transitionSubject({ accountId: subjectAcct }, { subjectId, event: "confirm_deleted" }, step()),
    ).rejects.toMatchObject({ code: "forbidden" });
    const pending = await services.transitionSubject({ accountId: executor }, { subjectId, event: "request_activation" }, step());
    expect(pending.lifecycleState).toBe("ACTIVATION_PENDING");

    const opened = await services.openCase({ accountId: executor }, { subjectId });
    await expect(
      services.recordDecision({ accountId: executor }, { caseId: opened.id, decision: "APPROVE" }, { stepUp: stepUpNow() }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/forbidden|conflict|invalid/) });

    await services.recordDecision({ accountId: reviewer1 }, { caseId: opened.id, decision: "APPROVE" }, { stepUp: stepUpNow() });
    const approved = await services.recordDecision(
      { accountId: reviewer2 },
      { caseId: opened.id, decision: "APPROVE" },
      { stepUp: stepUpNow() },
    );
    expect(approved.status).toBe("APPROVED");
  }, 240_000);

  it("requires step-up for privileged grant revoke", async () => {
    const grant = await services.createGrant(
      { accountId: owner },
      { subjectId, granteeAccountId: viewer, action: "PREVIEW" },
      { stepUp: stepUpNow() },
    );
    await expect(
      services.revokeGrant({ accountId: owner }, { subjectId, grantId: grant.id }),
    ).rejects.toMatchObject({ code: "step_up_required" });
  });
});