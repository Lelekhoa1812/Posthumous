import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HEIR_ATTESTATION_VERSION } from "@posthumous/contracts";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;

if (testUrl) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

function silentWav(rate = 44100, samples = 44100): Uint8Array {
  const out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + samples * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(samples * 2, 40);
  return new Uint8Array(out);
}

describe.skipIf(!testUrl)("voice heir attestation & revocation (X2, Neon test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let helpers: typeof import("./helpers");
  let owner: string;
  let executor: string;
  let viewer: string;
  let workspaceId: string;
  let subjectId: string;
  let replicaId: string;
  let consentVersion: number;

  const epochOf = async (): Promise<number> => {
    const row = await db.withOwner((tx) =>
      tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    return Number(row.policy_epoch);
  };

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();

    owner = await helpers.fixtureAccount(helpers.fixtureIdent("heir-owner", run));
    executor = await helpers.fixtureAccount(helpers.fixtureIdent("heir-executor", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("heir-viewer", run));

    await helpers.attestAdult(owner);
    await helpers.attestAdult(executor);
    await helpers.attestAdult(viewer);

    // Grant owner step-up to set up the deceased memorial.
    await helpers.grantStepUp(owner);
    workspaceId = (await services.createWorkspace({ accountId: owner }, { name: `Heir ${run}` })).id;
    subjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: "Fixture deceased", locale: "en" })).id;
    await services.attestDeath({ accountId: owner }, { subjectId });
    await services.openPosthumousMemorial(
      { accountId: owner },
      { subjectId, termsVersion: "posthumous-terms-2026-12", includeVoice: true },
    );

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

    // Seat a second heir (EXECUTOR) and a plain VIEWER on the same subject.
    await db.withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values([
          {
            workspace_id: workspaceId,
            account_id: executor,
            subject_id: subjectId,
            role: "EXECUTOR",
            granted_by: owner,
            status: "ACTIVE",
          },
          {
            workspace_id: workspaceId,
            account_id: viewer,
            subject_id: subjectId,
            role: "VIEWER",
            granted_by: owner,
            status: "ACTIVE",
          },
        ])
        .execute();
    });

    // Seed an ACTIVE voice replica through valid replicas_guard transitions.
    replicaId = await db.withActor({ accountId: owner }, async (tx) => {
      const inserted = await tx
        .insertInto("replicas")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          modality: "VOICE",
          provider_id: "fish_audio",
          consent_version: consentVersion,
          display_name: "Fixture Heir Voice",
          language: "en",
          created_by: owner,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const move = (state: string, patch: Record<string, unknown> = {}) =>
        tx.updateTable("replicas").set({ state, ...patch }).where("id", "=", inserted.id).execute();
      await move("ELIGIBILITY_PENDING");
      await move("PROVISIONING");
      await move("VALIDATING", { opaque_provider_ref: `fish_audio:000000000000:fixture-heir-${run}` });
      await move("APPROVED");
      await move("ACTIVE");
      return inserted.id;
    });
  }, 120_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  it("requires step-up for recordHeirAttestation, records attestation, and bumps policy_epoch", async () => {
    // step_up_grants is append-only; verify step_up_required using executor (no grant yet) and an unbound/other session.
    await expect(
      services.recordHeirAttestation(
        { accountId: executor },
        { subjectId, relationship: "executor_or_administrator", statementVersion: HEIR_ATTESTATION_VERSION, confirmed: true },
        { idempotencyKey: helpers.idemKey() },
      ),
    ).rejects.toMatchObject({ code: "step_up_required" });

    await expect(
      services.recordHeirAttestation(
        { accountId: owner, sessionFingerprint: "f".repeat(64) },
        { subjectId, relationship: "child", statementVersion: HEIR_ATTESTATION_VERSION, confirmed: true },
        { idempotencyKey: helpers.idemKey() },
      ),
    ).rejects.toMatchObject({ code: "step_up_required" });

    // Owner with their valid step-up grant records the heir attestation.
    const epochBefore = await epochOf();
    const recorded = await services.recordHeirAttestation(
      { accountId: owner },
      { subjectId, relationship: "child", statementVersion: HEIR_ATTESTATION_VERSION, confirmed: true },
      { idempotencyKey: helpers.idemKey() },
    );

    expect(recorded.attestation.relationship).toBe("child");
    expect(recorded.attestation.statementVersion).toBe(HEIR_ATTESTATION_VERSION);
    expect(recorded.attestation.attestedByYou).toBe(true);
    expect(await epochOf()).toBeGreaterThan(epochBefore);

    const ownerView = await services.getVoiceOverview({ accountId: owner }, { subjectId });
    expect(ownerView.heirAttestations).toHaveLength(1);
    expect(ownerView.heirAttestations[0]?.attestedByYou).toBe(true);

    const executorView = await services.getVoiceOverview({ accountId: executor }, { subjectId });
    expect(executorView.heirAttestations).toHaveLength(1);
    expect(executorView.heirAttestations[0]?.attestedByYou).toBe(false);
  });

  it("refuses self-revocation (409 heir_revoke_requires_other_heir) and non-heir revocation", async () => {
    await expect(
      services.revokeHeirAttestation(
        { accountId: owner },
        { subjectId, reason: "recorded_in_error" },
        { idempotencyKey: helpers.idemKey() },
      ),
    ).rejects.toMatchObject({ code: "conflict", message: "heir_revoke_requires_other_heir" });

    await helpers.grantStepUp(viewer);
    await expect(
      services.revokeHeirAttestation(
        { accountId: viewer },
        { subjectId, reason: "other_heir_objects" },
        { idempotencyKey: helpers.idemKey() },
      ),
    ).rejects.toMatchObject({ code: "forbidden", message: "role_insufficient" });
  });

  /** Renders one line with named mocks and returns what was written to the cache and what is still there. */
  const renderOneClip = async () => {
    const voice = await import("../../src/voice");
    const stored = new Set<string>();
    const wrote: string[] = [];
    // Named mocks: an in-memory clip cache and a synthesiser returning one second of silence.
    voice.configureVoiceRuntimeForTests({
      previewCache: {
        read: async () => null,
        write: async (key) => {
          wrote.push(key);
          stored.add(key);
        },
        remove: async (key) => void stored.delete(key),
      },
      synthesiser: { speak: async () => ({ bytes: silentWav() }) } as never,
    });
    try {
      await voice.speakMemorialSpoken(
        { accountId: owner },
        {
          workspaceId,
          subjectId,
          replicaId,
          ref: { provider: "fish_audio", id: `fixture-heir-${run}`, keyFp: "000000000000" } as never,
          fishModel: "s1",
          spoken: "A fixture line.",
          language: "en",
        },
      );
    } finally {
      voice.configureVoiceRuntimeForTests({});
    }
    return { wrote, stored };
  };

  it("keeps a rendered clip while the voice is active", async () => {
    const { wrote, stored } = await renderOneClip();
    expect(wrote).toHaveLength(1);
    expect(stored.size).toBe(1);
  });

  it("lets a second heir/executor revoke with step-up, bumps policy_epoch, and suspends the active replica", async () => {
    // Executor without step-up is refused.
    await expect(
      services.revokeHeirAttestation(
        { accountId: executor },
        { subjectId, reason: "other_heir_objects" },
        { idempotencyKey: helpers.idemKey() },
      ),
    ).rejects.toMatchObject({ code: "step_up_required" });

    await helpers.grantStepUp(executor);
    const epochBefore = await epochOf();
    const revoked = await services.revokeHeirAttestation(
      { accountId: executor },
      { subjectId, reason: "other_heir_objects" },
      { idempotencyKey: helpers.idemKey() },
    );

    expect(revoked.subjectId).toBe(subjectId);
    expect(revoked.withdrawnCount).toBe(1);
    expect(revoked.suspendedReplicaIds).toEqual([replicaId]);
    expect(await epochOf()).toBeGreaterThan(epochBefore);

    // Active replica is now SUSPENDED.
    const replicaRow = await db.withOwner((tx) =>
      tx.selectFrom("replicas").select(["id", "state"]).where("id", "=", replicaId).executeTakeFirstOrThrow(),
    );
    expect(replicaRow.state).toBe("SUSPENDED");

    // Withdrawn attestation is preserved as evidence with revoked_by & revoke_reason.
    const attRows = await db.withOwner((tx) =>
      tx
        .selectFrom("voice_heir_attestations")
        .select(["revoked_at", "revoked_by", "revoke_reason"])
        .where("subject_id", "=", subjectId)
        .execute(),
    );
    expect(attRows).toHaveLength(1);
    expect(attRows[0]?.revoked_at).not.toBeNull();
    expect(attRows[0]?.revoked_by).toBe(executor);
    expect(attRows[0]?.revoke_reason).toBe("other_heir_objects");

    // Studio overview now shows no current attestations.
    const overviewAfter = await services.getVoiceOverview({ accountId: owner }, { subjectId });
    expect(overviewAfter.heirAttestations).toEqual([]);
  });


  it("removes a clip that finishes rendering after the voice was withdrawn", async () => {
    const { wrote, stored } = await renderOneClip();
    expect(wrote).toHaveLength(1);
    expect(stored.size).toBe(0);
  });
});
