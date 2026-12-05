import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;

if (testUrl) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

/** No speech keys are configured, so the reconciler makes no provider calls and a saved reference cannot be removed. */
describe.skipIf(!testUrl)("voice reconciler (test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let owner: string;
  let workspaceId: string;
  let subjectId: string;
  let consentVersion: number;

  beforeAll(async () => {
    const helpers = await import("./helpers");
    const voice = await import("@posthumous/voice");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    services.configureVoiceRuntimeForTests({ state: new voice.MemoryKeyStateStore(), env: {} });
    // Clear abandoned fixture rows older than 5 minutes so global limit=50 queue is never starved by prior interrupted test runs.
    await db.withOwner(async (tx) => {
      await db.sql`
        update replicas r
        set state = 'FAILED', failure_code = 'test_cleanup'
        from subjects s
        where s.id = r.subject_id
          and s.is_fixture = true
          and r.state in ('PROVISIONING', 'VALIDATING')
          and r.updated_at < now() - interval '5 minutes'
      `.execute(tx);
      await db.sql`
        update replicas r
        set state = 'DELETED', opaque_provider_ref = null
        from subjects s
        where s.id = r.subject_id
          and s.is_fixture = true
          and r.state = 'DELETING'
          and r.updated_at < now() - interval '5 minutes'
      `.execute(tx);
    });
    owner = await helpers.fixtureAccount(helpers.fixtureIdent("reconcile-owner", run));
    helpers.installStepUpMock();
    await helpers.grantStepUp(owner);
    await helpers.attestAdult(owner);
    workspaceId = (await services.createWorkspace({ accountId: owner }, { name: `Reconcile ${run}` })).id;
    subjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: "Fixture parent", locale: "en" })).id;
    await services.attestDeath({ accountId: owner }, { subjectId });
    await services.openPosthumousMemorial({ accountId: owner }, { subjectId, termsVersion: "posthumous-terms-2026-12", includeVoice: true });
    const consent = await db.withOwner((tx) =>
      tx
        .selectFrom("consent_state")
        .select("version")
        .where("subject_id", "=", subjectId)
        .where("purpose", "=", "voice_replica")
        .where("state", "=", "ACTIVE")
        .executeTakeFirstOrThrow(),
    );
    consentVersion = Number(consent.version);
  });

  afterAll(async () => {
    if (db && workspaceId) {
      await db
        .withOwner(async (tx) => {
          await tx
            .updateTable("replicas")
            .set({ state: "FAILED", failure_code: "test_cleanup" })
            .where("workspace_id", "=", workspaceId)
            .where("state", "in", ["PROVISIONING", "VALIDATING"])
            .execute();
          await tx
            .updateTable("replicas")
            .set({ state: "DELETED", opaque_provider_ref: null })
            .where("workspace_id", "=", workspaceId)
            .where("state", "=", "DELETING")
            .execute();
        })
        .catch(() => undefined);
    }
    services?.configureVoiceRuntimeForTests({});
    await db?.closeDb();
  });

  async function replicaIn(state: "PROVISIONING" | "VALIDATING" | "DELETING", ref?: string): Promise<string> {
    return db.withActor({ accountId: owner }, async (tx) => {
      const { id } = await tx
        .insertInto("replicas")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          modality: "VOICE",
          provider_id: "fish_audio",
          consent_version: consentVersion,
          display_name: "Fixture voice",
          language: "en",
          created_by: owner,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const to = (s: string, patch: Record<string, unknown> = {}) =>
        tx.updateTable("replicas").set({ state: s, ...patch }).where("id", "=", id).execute();
      if (state === "DELETING") {
        await to("DELETING");
        return id;
      }
      await to("ELIGIBILITY_PENDING");
      await to("PROVISIONING");
      if (state === "VALIDATING") await to("VALIDATING", { opaque_provider_ref: ref });
      return id;
    });
  }

  const read = (id: string) =>
    db.withOwner((tx) =>
      tx.selectFrom("replicas").select(["state", "failure_code", "opaque_provider_ref"]).where("id", "=", id).executeTakeFirstOrThrow(),
    );

  /** The test branch is shared, so older stale rows may come first; repeat until this run's rows settle. */
  async function reconcileUntil(id: string, settled: (state: string) => boolean) {
    for (let i = 0; i < 6; i += 1) {
      await services.reconcileVoiceReplicas({ buildStaleMs: 0, deleteStaleMs: 0, limit: 50 });
      const row = await read(id);
      if (settled(row.state)) return row;
    }
    return read(id);
  }

  it("keeps the cross-workspace listing away from request code", async () => {
    await expect(
      db.withActor({ accountId: owner }, (tx) => db.sql`select * from app.stale_voice_replicas(60, 60, 5)`.execute(tx)),
    ).rejects.toThrow(/permission denied/);
  });

  it("leaves a build that may still be running alone", async () => {
    const id = await replicaIn("PROVISIONING");
    await services.reconcileVoiceReplicas({ limit: 50 });
    expect((await read(id)).state).toBe("PROVISIONING");
    await reconcileUntil(id, (s) => s !== "PROVISIONING");
  }, 120_000);

  it("fails an interrupted build so the family can try again", async () => {
    const id = await replicaIn("PROVISIONING");
    const row = await reconcileUntil(id, (s) => s !== "PROVISIONING");
    expect(row).toMatchObject({ state: "FAILED", failure_code: "build_interrupted", opaque_provider_ref: null });
  }, 120_000);

  it("hands a voice the provider still holds to the deletion loop, which keeps it until removal succeeds", async () => {
    const ref = "fish_audio:000000000000:fixture-orphan";
    const id = await replicaIn("VALIDATING", ref);
    const row = await reconcileUntil(id, (s) => s !== "VALIDATING");
    expect(row).toMatchObject({ state: "DELETING", failure_code: "build_interrupted", opaque_provider_ref: ref });
    const again = await services.reconcileVoiceReplicas({ buildStaleMs: 0, deleteStaleMs: 0, limit: 50 });
    expect(again.held).toBeGreaterThan(0);
    expect((await read(id)).state).toBe("DELETING");
    await db.withOwner((tx) => tx.updateTable("replicas").set({ state: "DELETED", opaque_provider_ref: null }).where("id", "=", id).execute());
  }, 120_000);

  it("finishes a deletion that has no provider voice left", async () => {
    const id = await replicaIn("DELETING");
    const row = await reconcileUntil(id, (s) => s !== "DELETING");
    expect(row).toMatchObject({ state: "DELETED", opaque_provider_ref: null });
    const events = await db.withOwner((tx) =>
      tx
        .selectFrom("outbox")
        .select("payload")
        .where("aggregate_id", "=", id)
        .where("event_type", "=", "replica.state_changed")
        .execute(),
    );
    expect(events.map((e) => (e.payload as { to: string }).to)).toContain("DELETED");
  }, 120_000);
});
