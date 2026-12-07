import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST ?? process.env.NEON_POSTGRES_URL;
const runIntegration = !(process.env.CI && !testUrl);

if (runIntegration) {
  if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST required");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

describe.skipIf(!runIntegration)("family invitations", () => {
  let closeDb: () => Promise<void>;
  let withOwner: typeof import("@posthumous/db").withOwner;
  let services: typeof import("../../src/index");
  let fixtureAccount: typeof import("./helpers").fixtureAccount;
  let fixtureIdent: typeof import("./helpers").fixtureIdent;
  let attestAdult: typeof import("./helpers").attestAdult;

  let owner: string;
  let stranger: string;
  let subjectId: string;
  let workspaceId: string;
  let audienceId: string;

  beforeAll(async () => {
    const helpers = await import("./helpers");
    fixtureAccount = helpers.fixtureAccount;
    fixtureIdent = helpers.fixtureIdent;
    attestAdult = helpers.attestAdult;
    helpers.installStepUpMock();
    const db = await import("@posthumous/db");
    closeDb = db.closeDb;
    withOwner = db.withOwner;
    services = await import("../../src/index");

    owner = await fixtureAccount(fixtureIdent("p-owner", run));
    stranger = await fixtureAccount(fixtureIdent("p-stranger", run));
    await helpers.grantStepUp(owner);
    await attestAdult(owner);
    await attestAdult(stranger);

    const ws = await services.createWorkspace({ accountId: owner }, { name: `People ${run}` });
    workspaceId = ws.id;
    const subj = await services.createSubject(
      { accountId: owner },
      { workspaceId, displayName: `Fixture ${run}`, locale: "en" },
    );
    subjectId = subj.id;

    await withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values({
          workspace_id: workspaceId,
          account_id: owner,
          subject_id: subjectId,
          role: "OWNER",
          granted_by: owner,
          status: "ACTIVE",
        })
        .execute();
    });

    audienceId = await withOwner(async (tx) => {
      const row = await tx
        .insertInto("audiences")
        .values({ workspace_id: workspaceId, subject_id: subjectId, name: `family ${run}` })
        .returning("id")
        .executeTakeFirstOrThrow();
      return row.id;
    });
  }, 180_000);

  afterAll(async () => {
    await closeDb?.();
  });

  const epochOf = async () =>
    Number(
      (await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow()))
        .policy_epoch,
    );

  it("keeper invites → stranger accepts → talk grant → stop talk keeps membership", async () => {
    const inv = await services.createFamilyInvitation(
      { accountId: owner },
      {
        subjectId,
        audienceId,
        inviteLabel: "Granddaughter",
        allowTalk: true,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    );
    expect(inv.token).toBeDefined();

    await services.acceptFamilyInvitation(
      { accountId: stranger },
      { token: inv.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" },
    );

    const grants = await withOwner((tx) =>
      tx
        .selectFrom("grants")
        .select(["action", "revoked_at"])
        .where("subject_id", "=", subjectId)
        .where("grantee_account_id", "=", stranger)
        .execute(),
    );
    expect(grants.some((g) => g.action === "MEMORIAL_TEXT" && g.revoked_at == null)).toBe(true);

    const membership = await withOwner((tx) =>
      tx
        .selectFrom("memberships")
        .selectAll()
        .where("subject_id", "=", subjectId)
        .where("account_id", "=", stranger)
        .where("status", "=", "ACTIVE")
        .executeTakeFirst(),
    );
    expect(membership?.id).toBeTruthy();

    const e0 = await epochOf();
    await services.stopTalk(
      { accountId: owner },
      { subjectId, membershipId: membership!.id },
      undefined,
    );
    expect(await epochOf()).toBeGreaterThan(e0);

    const after = await withOwner((tx) =>
      tx
        .selectFrom("grants")
        .select(["action", "revoked_at"])
        .where("subject_id", "=", subjectId)
        .where("grantee_account_id", "=", stranger)
        .where("action", "=", "MEMORIAL_TEXT")
        .executeTakeFirst(),
    );
    expect(after?.revoked_at).toBeTruthy();

    const stillMember = await withOwner((tx) =>
      tx
        .selectFrom("memberships")
        .select("status")
        .where("id", "=", membership!.id)
        .executeTakeFirstOrThrow(),
    );
    expect(stillMember.status).toBe("ACTIVE");
  }, 120_000);

  it("refuses reused or unknown tokens with invitation_not_valid", async () => {
    const other = await fixtureAccount(fixtureIdent("p-other", run));
    await attestAdult(other);
    const inv = await services.createFamilyInvitation(
      { accountId: owner },
      { subjectId, allowTalk: false, expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
    );
    await services.acceptFamilyInvitation(
      { accountId: other },
      { token: inv.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" },
    );
    await expect(
      services.acceptFamilyInvitation(
        { accountId: stranger },
        { token: inv.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" },
      ),
    ).rejects.toMatchObject({ message: "invitation_not_valid" });

    await expect(
      services.acceptInvitation({ accountId: stranger }, { token: randomUUID().replace(/-/g, "") + "abcdefghijklmnop" }),
    ).rejects.toMatchObject({ message: "invitation_not_valid" });
  });
});
describe.skipIf(!runIntegration)("invitation definer functions", () => {
  let closeDb: () => Promise<void>;
  let withOwner: typeof import("@posthumous/db").withOwner;
  let services: typeof import("../../src/index");
  let helpers: typeof import("./helpers");
  let owner: string;
  let ownerEmail: string;
  let subjectId: string;

  beforeAll(async () => {
    helpers = await import("./helpers");
    const db = await import("@posthumous/db");
    closeDb = db.closeDb;
    withOwner = db.withOwner;
    services = await import("../../src/index");
    const ident = helpers.fixtureIdent("d-owner", run);
    ownerEmail = ident.email!;
    owner = await helpers.fixtureAccount(ident);
    helpers.installStepUpMock();
    await helpers.grantStepUp(owner);
    await helpers.attestAdult(owner);
    const ws = await services.createWorkspace({ accountId: owner }, { name: `Definer ${run}` });
    subjectId = (await services.createSubject({ accountId: owner }, { workspaceId: ws.id, displayName: `Fixture d${run}`, locale: "en" })).id;
  }, 180_000);

  afterAll(async () => {
    await closeDb?.();
  });

  const invite = (allowTalk: boolean) =>
    services.createFamilyInvitation({ accountId: owner }, { subjectId, allowTalk, expiresAt: new Date(Date.now() + 3_600_000).toISOString() });

  it("the signed-out preview never shows the keeper's email", async () => {
    await withOwner((tx) => tx.updateTable("accounts").set({ display_name: null }).where("id", "=", owner).execute());
    const inv = await invite(false);
    const preview = await services.peekInvitation({ token: inv.token! });
    expect(preview?.keeperDisplayName).toBeNull();
    expect(JSON.stringify(preview)).not.toContain(ownerEmail);
  });

  it("peek treats a malformed token like an unknown one", async () => {
    await expect(services.peekInvitation({ token: "short" })).resolves.toBeNull();
    await expect(services.peekInvitation({ token: "x".repeat(43) })).resolves.toBeNull();
  });

  it("accept issues each grant once, even across two invitations", async () => {
    const listener = await helpers.fixtureAccount(helpers.fixtureIdent("d-listener", run));
    await helpers.attestAdult(listener);
    for (const _ of [1, 2]) {
      const inv = await invite(true);
      await services.acceptFamilyInvitation({ accountId: listener }, { token: inv.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" });
    }
    const grants = await withOwner((tx) =>
      tx.selectFrom("grants").select("action").where("subject_id", "=", subjectId).where("grantee_account_id", "=", listener).where("revoked_at", "is", null).execute(),
    );
    expect(grants.filter((g) => g.action === "MEMORIAL_TEXT")).toHaveLength(1);
  });

  it("records the adult confirmation from the accept form, so a new listener is not refused everything", async () => {
    // No attestAdult() here: this is a listener whose only adult confirmation is the invitation form.
    const listener = await helpers.fixtureAccount(helpers.fixtureIdent("d-new-listener", run));
    const inv = await invite(true);
    await services.acceptFamilyInvitation({ accountId: listener }, { token: inv.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" });
    const account = await withOwner((tx) => tx.selectFrom("accounts").select("adult_attested_at").where("id", "=", listener).executeTakeFirstOrThrow());
    expect(account.adult_attested_at).not.toBeNull();
    await expect(services.recordListenerDisclosure({ accountId: listener }, { subjectId, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" })).resolves.toMatchObject({ subjectId });
  });

  it("a listener can leave on their own; their seat and grants end and the keeper cannot be removed this way", async () => {
    const listener = await helpers.fixtureAccount(helpers.fixtureIdent("d-leaver", run));
    const inv = await invite(true);
    await services.acceptFamilyInvitation({ accountId: listener }, { token: inv.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" });
    const epochBefore = await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow());

    const left = await services.leaveMemorial({ accountId: listener }, { subjectId });
    expect(left.seatsLeft).toBeGreaterThanOrEqual(1);

    const [seats, grants, epochAfter] = await withOwner(async (tx) => [
      await tx.selectFrom("memberships").select("status").where("subject_id", "=", subjectId).where("account_id", "=", listener).execute(),
      await tx.selectFrom("grants").select("id").where("subject_id", "=", subjectId).where("grantee_account_id", "=", listener).where("revoked_at", "is", null).execute(),
      await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow(),
    ] as const);
    expect(seats.every((m) => m.status === "REVOKED")).toBe(true);
    expect(grants).toEqual([]);
    expect(Number(epochAfter.policy_epoch)).toBeGreaterThan(Number(epochBefore.policy_epoch));

    await expect(services.leaveMemorial({ accountId: listener }, { subjectId })).rejects.toMatchObject({ message: "subject_not_found" });
    await expect(services.leaveMemorial({ accountId: owner }, { subjectId })).rejects.toMatchObject({ message: "steward_cannot_leave" });
  });

  it("a non-member cannot record a disclosure, even by calling the function directly", async () => {
    const outsider = await helpers.fixtureAccount(helpers.fixtureIdent("d-outsider", run));
    const { sql, withActor } = await import("@posthumous/db");
    await expect(
      withActor({ accountId: outsider }, (tx) => sql`select app.record_listener_disclosure(${subjectId}::uuid, 'v')`.execute(tx)),
    ).rejects.toThrow(/not a member/);
    await expect(
      withActor({ accountId: outsider }, (tx) => sql`select app.issue_invitation_grants('x')`.execute(tx)),
    ).rejects.toThrow(/does not exist/);
  });
});

describe.skipIf(!runIntegration)("invitations on a frozen memorial", () => {
  it("accept fails while the memorial is frozen", async () => {
    const helpers = await import("./helpers");
    const db = await import("@posthumous/db");
    const services = await import("../../src/index");
    const owner = await helpers.fixtureAccount(helpers.fixtureIdent("f-owner", run));
    const listener = await helpers.fixtureAccount(helpers.fixtureIdent("f-listener", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(owner);
    await helpers.attestAdult(owner);
    await helpers.attestAdult(listener);
    const ws = await services.createWorkspace({ accountId: owner }, { name: `Frozen ${run}` });
    const subjectId = (await services.createSubject({ accountId: owner }, { workspaceId: ws.id, displayName: `Fixture f${run}`, locale: "en" })).id;
    const inv = await services.createFamilyInvitation({ accountId: owner }, { subjectId, allowTalk: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    // Before freeze, signed-out peek returns the preview.
    expect(await services.peekInvitation({ token: inv.token! })).not.toBeNull();
    await db.withOwner((tx) => tx.updateTable("subjects").set({ lifecycle_state: "FROZEN" }).where("id", "=", subjectId).execute());
    // Migration 0046: peek hides FROZEN, DELETION_PENDING, and DELETED subjects.
    expect(await services.peekInvitation({ token: inv.token! })).toBeNull();
    await db.withOwner((tx) => tx.updateTable("subjects").set({ lifecycle_state: "DELETION_PENDING" }).where("id", "=", subjectId).execute());
    expect(await services.peekInvitation({ token: inv.token! })).toBeNull();
    await db.withOwner((tx) => tx.updateTable("subjects").set({ lifecycle_state: "DELETED" }).where("id", "=", subjectId).execute());
    expect(await services.peekInvitation({ token: inv.token! })).toBeNull();
    await expect(
      services.acceptFamilyInvitation({ accountId: listener }, { token: inv.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" }),
    ).rejects.toMatchObject({ message: "invitation_not_valid" });
    await expect(
      services.createFamilyInvitation({ accountId: owner }, { subjectId, allowTalk: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await db.closeDb();
  }, 120_000);

  it("enforces case-insensitive invited_email match, returns actual role, and enforces MAX_INVITE_MS + audience ownership on createInvitation", async () => {
    const helpers = await import("./helpers");
    const db = await import("@posthumous/db");
    const services = await import("../../src/index");
    const owner = await helpers.fixtureAccount(helpers.fixtureIdent("e-owner", run));
    const intendedIdent = helpers.fixtureIdent("e-reviewer", run);
    const intended = await helpers.fixtureAccount(intendedIdent);
    const wrongUser = await helpers.fixtureAccount(helpers.fixtureIdent("e-wrong", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(owner);
    await helpers.attestAdult(owner);
    await helpers.attestAdult(intended);
    await helpers.attestAdult(wrongUser);

    const ws = await services.createWorkspace({ accountId: owner }, { name: `EmailLock ${run}` });
    const subjectA = (await services.createSubject({ accountId: owner }, { workspaceId: ws.id, displayName: `Subj A ${run}`, locale: "en" })).id;
    const subjectB = (await services.createSubject({ accountId: owner }, { workspaceId: ws.id, displayName: `Subj B ${run}`, locale: "en" })).id;

    const audB = await db.withOwner(async (tx) =>
      (await tx.insertInto("audiences").values({ workspace_id: ws.id, subject_id: subjectB, name: `other-${run}` }).returning("id").executeTakeFirstOrThrow()).id,
    );

    // Expiry beyond 30 days is rejected.
    await expect(
      services.createInvitation(
        { accountId: owner },
        { subjectId: subjectA, role: "REVIEWER", expiresAt: new Date(Date.now() + 35 * 24 * 3_600_000).toISOString() },
      ),
    ).rejects.toMatchObject({ code: "invalid", message: "invitation_expiry_out_of_range" });

    // Cross-subject audienceId is rejected.
    await expect(
      services.createInvitation(
        { accountId: owner },
        { subjectId: subjectA, role: "REVIEWER", audienceId: audB, expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
      ),
    ).rejects.toMatchObject({ code: "not_found", message: "audience_not_found" });

    // Create an email-locked REVIEWER invitation using uppercase email to verify case-insensitive matching.
    const inv = await services.createInvitation(
      { accountId: owner },
      {
        subjectId: subjectA,
        role: "REVIEWER",
        invitedEmail: intendedIdent.email!.toUpperCase(),
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    );

    // Mismatched account email is rejected with 403 invitation_email_mismatch (and token stays unconsumed).
    await expect(
      services.acceptInvitation({ accountId: wrongUser }, { token: inv.token! }),
    ).rejects.toMatchObject({ code: "forbidden", message: "invitation_email_mismatch" });

    // Intended recipient accepts cleanly and receives actual role "REVIEWER" (not hardcoded "VIEWER").
    const accepted = await services.acceptInvitation({ accountId: intended }, { token: inv.token! });
    expect(accepted).toMatchObject({
      invitationId: inv.id,
      workspaceId: ws.id,
      subjectId: subjectA,
      role: "REVIEWER",
    });

    await db.closeDb();
  }, 120_000);

  it("accept returns the existing higher membership role, not the lower invitation role (review R5)", async () => {
    const helpers = await import("./helpers");
    const db = await import("@posthumous/db");
    const services = await import("../../src/index");
    const owner = await helpers.fixtureAccount(helpers.fixtureIdent("r5-owner", run));
    const invitee = await helpers.fixtureAccount(helpers.fixtureIdent("r5-invitee", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(owner);
    await helpers.attestAdult(owner);
    await helpers.attestAdult(invitee);

    const ws = await services.createWorkspace({ accountId: owner }, { name: `R5 ${run}` });
    const subjectId = (await services.createSubject({ accountId: owner }, { workspaceId: ws.id, displayName: `R5 subj ${run}`, locale: "en" })).id;

    // The invitee already holds an EXECUTOR seat on this subject. A VIEWER invitation must not report VIEWER.
    await db.withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values({ workspace_id: ws.id, account_id: invitee, subject_id: subjectId, role: "EXECUTOR", granted_by: owner, status: "ACTIVE" })
        .execute();
    });

    const inv = await services.createInvitation(
      { accountId: owner },
      { subjectId, role: "VIEWER", expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
    );
    const accepted = await services.acceptInvitation({ accountId: invitee }, { token: inv.token! });
    expect(accepted).toMatchObject({ workspaceId: ws.id, subjectId, role: "EXECUTOR" });

    await db.closeDb();
  }, 120_000);
});
