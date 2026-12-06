import { randomUUID } from "node:crypto";
import { loadLimits } from "@posthumous/contracts";
import { encodeWav, spokenText } from "@posthumous/voice";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { estimateSeconds } from "../../src/talk-voice";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);

if (runIntegration && testUrl) {
  if (process.env.NEON_POSTGRES_URL && testUrl === process.env.NEON_POSTGRES_URL) {
    throw new Error("NEON_POSTGRES_URL_TEST must not equal NEON_POSTGRES_URL");
  }
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) {
    throw new Error("do not use direct owner URL");
  }
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);
const EMBED_MODEL = "nim-nemotron-3.5-embed-8b-2048";

/**
 * Live Neon test-branch integration suite for talk admission rate limiting (`admitTalkTurn`) and synthetic voice
 * daily quota locking, concurrency safety, and zero-charge validation (`talk-voice.ts` against real Postgres
 * `speech_usage` + `pg_advisory_xact_lock`).
 *
 * External Fish Audio network calls and S3 byte cache are replaced with named test-only mock adapters
 * (`configureVoiceRuntimeForTests`, AGENTS.md Invariant 8). All service calls run under `withActor` + forced RLS.
 */
describe.skipIf(!runIntegration)("talk turn rate limit & voice quota concurrency (Neon test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let helpers: typeof import("./helpers");

  let owner: string;
  let viewer1: string;
  let viewer2: string;
  let speakerA: string;
  let speakerB: string;
  let workspaceId: string;
  let subjectId: string;
  let snapshotId: string;
  let audienceId: string;
  let session1Id: string;
  let session2Id: string;
  let speakerASessionId: string;
  let speakerBSessionId: string;

  const mockByteCache = new Map<string, Uint8Array>();
  const mockSynthCalls: string[] = [];

  function installMockVoiceAdapters(): void {
    mockByteCache.clear();
    mockSynthCalls.length = 0;
    services.configureVoiceRuntimeForTests({
      // Named mock synthesiser: returns 1s silent 24 kHz WAV and records each spoken text without touching Fish Audio.
      synthesiser: {
        async speak(_ref: unknown, text: string) {
          mockSynthCalls.push(text);
          return { bytes: encodeWav(new Float32Array(24_000), 24_000), mime: "audio/wav" };
        },
      } as never,
      // Named mock byte cache: isolates cache misses/hits in memory without requiring S3.
      previewCache: {
        async read(key: string) {
          return mockByteCache.get(key) ?? null;
        },
        async write(key: string, bytes: Uint8Array) {
          mockByteCache.set(key, bytes);
        },
      } as never,
    });
  }

  async function seedCommittedSpeakTurn(sessionId: string, lines: readonly string[], seq: number): Promise<string> {
    const turnId = randomUUID();
    const requestId = randomUUID();
    await db.withOwner(async (tx) => {
      const subject = await tx
        .selectFrom("subjects")
        .select("policy_epoch")
        .where("id", "=", subjectId)
        .executeTakeFirstOrThrow();

      await tx
        .insertInto("turns")
        .values({
          id: turnId,
          workspace_id: workspaceId,
          session_id: sessionId,
          seq,
          request_id: requestId,
          generation_id: 1,
          input_text: "Tell me a story",
          response_class: "ANSWER",
          policy_epoch: subject.policy_epoch,
          state: "COMMITTED",
          committed_at: new Date(),
          output_envelope: {
            turnId,
            snapshotId,
            policyEpoch: Number(subject.policy_epoch),
            mode: "MEMORIAL_VOICE",
            disclosure: "AI_REPRESENTATION",
            outcome: "ANSWER",
            utterances: lines.map((text) => ({ text, kind: "DIRECT", claimIds: [], evidence: [] })),
          },
          speech: {
            locale: "en",
            lines: lines.map((text) => ({ text, voice: "SPEAK", speakText: text, caption: null })),
          },
        })
        .execute();
    });
    return turnId;
  }

  async function ttsSecondsToday(accountId: string): Promise<number> {
    const res = await db.withOwner((tx) =>
      db.sql<{ total: string | number | null }>`
        select coalesce(sum(units), 0) as total
        from speech_usage
        where account_id = ${accountId}::uuid
          and feature = 'tts'
          and unit_kind = 'audio_seconds'
          and created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc')
      `.execute(tx),
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();

    owner = await helpers.fixtureAccount(helpers.fixtureIdent("tq-owner", run));
    viewer1 = await helpers.fixtureAccount(helpers.fixtureIdent("tq-viewer1", run));
    viewer2 = await helpers.fixtureAccount(helpers.fixtureIdent("tq-viewer2", run));
    speakerA = await helpers.fixtureAccount(helpers.fixtureIdent("tq-speakerA", run));
    speakerB = await helpers.fixtureAccount(helpers.fixtureIdent("tq-speakerB", run));

    await helpers.attestAdult(owner);
    await helpers.attestAdult(viewer1);
    await helpers.attestAdult(viewer2);
    await helpers.attestAdult(speakerA);
    await helpers.attestAdult(speakerB);
    await helpers.grantStepUp(owner);

    // Open an ACTIVE_MEMORIAL posthumous memorial with voice consent active (matching ABAC memorial_voice requirements).
    workspaceId = (await services.createWorkspace({ accountId: owner }, { name: `Talk Quota ${run}` })).id;
    subjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: `Quota Subject ${run}`, locale: "en" })).id;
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

    await db.withOwner(async (tx) => {
      const snap = await tx
        .insertInto("snapshots")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          version: 1,
          policy_version: "pilot-2026-12",
          status: "PUBLISHED",
          embedding_model_id: EMBED_MODEL,
          published_at: new Date(),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      snapshotId = snap.id;

      await tx.updateTable("subjects").set({ active_snapshot_id: snapshotId }).where("id", "=", subjectId).execute();

      const audience = await tx
        .insertInto("audiences")
        .values({ workspace_id: workspaceId, subject_id: subjectId, name: `family-${run}` })
        .returning("id")
        .executeTakeFirstOrThrow();
      audienceId = audience.id;

      for (const viewerId of [viewer1, viewer2]) {
        await tx
          .insertInto("memberships")
          .values({
            workspace_id: workspaceId,
            account_id: viewerId,
            subject_id: subjectId,
            role: "VIEWER",
            granted_by: owner,
            status: "ACTIVE",
          })
          .execute();
        await tx
          .insertInto("audience_members")
          .values({ audience_id: audienceId, workspace_id: workspaceId, account_id: viewerId })
          .execute();
        await tx
          .insertInto("grants")
          .values([
            {
              workspace_id: workspaceId,
              subject_id: subjectId,
              grantee_account_id: viewerId,
              action: "MEMORIAL_TEXT",
              audience_id: audienceId,
              granted_by: owner,
            },
            {
              workspace_id: workspaceId,
              subject_id: subjectId,
              grantee_account_id: viewerId,
              action: "MEMORIAL_VOICE",
              audience_id: audienceId,
              granted_by: owner,
            },
          ])
          .execute();
      }

      // Seat speakerA and speakerB as workspace OWNER stewards on this posthumous memorial so their
      // `requireAbac(..., "memorial_voice")` calls pass live Postgres RLS (`consent_state` app_select)
      // and exercise `talk-voice.ts`'s daily quota locking & pg_advisory_xact_lock concurrency paths directly.
      for (const stewardId of [speakerA, speakerB]) {
        await tx
          .insertInto("memberships")
          .values({
            workspace_id: workspaceId,
            account_id: stewardId,
            subject_id: subjectId,
            role: "OWNER",
            granted_by: owner,
            status: "ACTIVE",
          })
          .execute();
      }

      // Seed one ACTIVE Fish Audio voice replica through valid replicas_guard transitions.
      const replica = await tx
        .insertInto("replicas")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          modality: "VOICE",
          provider_id: "fish_audio",
          consent_version: Number(consent.version),
          display_name: "Talk Quota Fixture Voice",
          language: "en",
          created_by: owner,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      const moveReplica = (state: string, patch: Record<string, unknown> = {}) =>
        tx.updateTable("replicas").set({ state, ...patch }).where("id", "=", replica.id).execute();
      await moveReplica("ELIGIBILITY_PENDING");
      await moveReplica("PROVISIONING");
      await moveReplica("VALIDATING", { opaque_provider_ref: `fish_audio:0123456789ab:quota-fixture-${run}` });
      await moveReplica("APPROVED");
      await moveReplica("ACTIVE");
    });

    session1Id = (await services.openTalk({ accountId: viewer1 }, subjectId, { locale: "en" })).sessionId;
    session2Id = (await services.openTalk({ accountId: viewer2 }, subjectId, { locale: "en" })).sessionId;
    speakerASessionId = (await services.openTalk({ accountId: speakerA }, subjectId, { locale: "en" })).sessionId;
    speakerBSessionId = (await services.openTalk({ accountId: speakerB }, subjectId, { locale: "en" })).sessionId;

    installMockVoiceAdapters();
  }, 120_000);

  afterEach(() => {
    installMockVoiceAdapters();
  });

  afterAll(async () => {
    services?.configureVoiceRuntimeForTests({});
    await db?.closeDb();
  });

  it("enforces admitTalkTurn per-viewer 1-minute turn rate limit against live Postgres turns", async () => {
    const limit = loadLimits().limits.text_turns_per_viewer_per_minute;
    expect(limit).toBeGreaterThanOrEqual(2);

    const subjectEpoch = await db.withOwner(async (tx) => {
      const s = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();
      return s.policy_epoch;
    });

    // Seed:
    // - (limit - 1) recent turns for viewer1 (within the last 60s)
    // - 3 older turns for viewer1 (5 minutes ago, outside the 1-minute rate window)
    // - 5 recent turns for viewer2 (must not count against viewer1)
    await db.withOwner(async (tx) => {
      for (let i = 1; i <= 3; i += 1) {
        await tx
          .insertInto("turns")
          .values({
            workspace_id: workspaceId,
            session_id: session1Id,
            seq: i,
            request_id: randomUUID(),
            generation_id: 1,
            policy_epoch: subjectEpoch,
            state: "COMMITTED",
            created_at: db.sql`now() - interval '5 minutes'`,
          })
          .execute();
      }
      for (let i = 1; i <= limit - 1; i += 1) {
        await tx
          .insertInto("turns")
          .values({
            workspace_id: workspaceId,
            session_id: session1Id,
            seq: 100 + i,
            request_id: randomUUID(),
            generation_id: 1,
            policy_epoch: subjectEpoch,
            state: "COMMITTED",
          })
          .execute();
      }
      for (let i = 1; i <= 5; i += 1) {
        await tx
          .insertInto("turns")
          .values({
            workspace_id: workspaceId,
            session_id: session2Id,
            seq: i,
            request_id: randomUUID(),
            generation_id: 1,
            policy_epoch: subjectEpoch,
            state: "COMMITTED",
          })
          .execute();
      }
    });

    // At (limit - 1) turns in the window, viewer1 is admitted.
    const admitted = await services.admitTalkTurn({ accountId: viewer1 }, session1Id);
    expect(admitted.recentTurnCount).toBe(limit - 1);

    // One more recent turn reaches `limit` -> viewer1 is refused with rate_limited!
    await db.withOwner((tx) =>
      tx
        .insertInto("turns")
        .values({
          workspace_id: workspaceId,
          session_id: session1Id,
          seq: 200,
          request_id: randomUUID(),
          generation_id: 1,
          policy_epoch: subjectEpoch,
          state: "COMMITTED",
        })
        .execute(),
    );

    await expect(services.admitTalkTurn({ accountId: viewer1 }, session1Id)).rejects.toMatchObject({
      code: "conflict",
      message: "rate_limited",
    });

    // viewer2 is unaffected by viewer1's turns and is still admitted.
    const v2Admitted = await services.admitTalkTurn({ accountId: viewer2 }, session2Id);
    expect(v2Admitted.recentTurnCount).toBe(5);
  });

  it("refuses segment_not_found with zero speech_usage charge and zero synthesiser calls", async () => {
    const turnId = await seedCommittedSpeakTurn(
      session1Id,
      ["The river market sold mangoes on Sunday mornings.", "Every autumn the lanterns floated down the canal."],
      300,
    );

    await expect(
      services.speakTalkLine({ accountId: viewer1 }, { sessionId: session1Id, turnId, lineIndex: 0, segment: 5 }),
    ).rejects.toMatchObject({
      code: "not_found",
      message: "segment_not_found",
    });

    expect(mockSynthCalls).toHaveLength(0);
    expect(await ttsSecondsToday(viewer1)).toBe(0);
  });

  it("enforces daily viewer voice quota against Postgres speech_usage and allows cached replays without extra charge", async () => {
    const line0 = "The river market sold mangoes on Sunday mornings.";
    const line1 = "Every autumn the lanterns floated down the canal.";
    const turnId = await seedCommittedSpeakTurn(speakerASessionId, [line0, line1], 1);

    const allowanceSeconds = loadLimits().limits.synthetic_voice_minutes_per_viewer_day * 60;
    const est0 = estimateSeconds(spokenText(line0, "en"));
    expect(est0).toBeGreaterThanOrEqual(1);

    // Pre-fill speakerA to (allowanceSeconds - est0) today, plus an older row from 2 days ago (must be ignored),
    // and pre-fill viewer1 with 500s today (must not affect speakerA).
    await db.withOwner((tx) =>
      tx
        .insertInto("speech_usage")
        .values([
          {
            workspace_id: workspaceId,
            account_id: speakerA,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: String(allowanceSeconds - est0),
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `tq-prefill-${run}`,
          },
          {
            workspace_id: workspaceId,
            account_id: speakerA,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: "300",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `tq-old-${run}`,
            created_at: db.sql`now() - interval '2 days'`,
          },
          {
            workspace_id: workspaceId,
            account_id: viewer1,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: "500",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `tq-other-viewer-${run}`,
          },
        ])
        .execute(),
    );

    // Line 0 fits exactly inside remaining daily quota -> succeeds and brings speakerA to allowanceSeconds.
    const first = await services.speakTalkLine({ accountId: speakerA }, { sessionId: speakerASessionId, turnId, lineIndex: 0 });
    expect(first.aiLabel).toBe(true);
    expect(first.mime).toBe("audio/wav");
    expect(mockSynthCalls).toHaveLength(1);
    expect(await ttsSecondsToday(speakerA)).toBe(allowanceSeconds);

    // Line 1 (uncached) exceeds daily quota -> refused with voice_quota_exceeded, zero additional synth or usage rows.
    await expect(
      services.speakTalkLine({ accountId: speakerA }, { sessionId: speakerASessionId, turnId, lineIndex: 1 }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "voice_quota_exceeded",
    });
    expect(mockSynthCalls).toHaveLength(1);
    expect(await ttsSecondsToday(speakerA)).toBe(allowanceSeconds);

    // Replaying line 0 hits the byte cache and succeeds without invoking the synthesiser or charging more quota.
    const cachedReplay = await services.speakTalkLine({ accountId: speakerA }, { sessionId: speakerASessionId, turnId, lineIndex: 0 });
    expect(cachedReplay.aiLabel).toBe(true);
    expect(mockSynthCalls).toHaveLength(1);
    expect(await ttsSecondsToday(speakerA)).toBe(allowanceSeconds);
  });

  it("serialises concurrent voice requests via pg_advisory_xact_lock so daily quota cannot be overrun", async () => {
    const concurrentLines = [
      "Morning rain fell over the garden.",
      "Afternoon wind shook the bamboo grove.",
      "Evening tea warmed the quiet kitchen.",
      "Night lanterns glowed beside the doorway.",
    ];
    const estimates = concurrentLines.map((line) => estimateSeconds(spokenText(line, "en")));
    const est = estimates[0]!;
    expect(estimates.every((e) => e === est)).toBe(true);

    const turnId = await seedCommittedSpeakTurn(speakerBSessionId, concurrentLines, 1);
    const allowanceSeconds = loadLimits().limits.synthetic_voice_minutes_per_viewer_day * 60;

    // Leave room for EXACTLY ONE of the 4 concurrent lines.
    await db.withOwner((tx) =>
      tx
        .insertInto("speech_usage")
        .values({
          workspace_id: workspaceId,
          account_id: speakerB,
          provider: "fish_audio",
          key_fp: "0123456789ab",
          feature: "tts",
          units: String(allowanceSeconds - est),
          unit_kind: "audio_seconds",
          status: "OK",
          request_id: `tq-race-prefill-${run}`,
        })
        .execute(),
    );

    const results = await Promise.allSettled(
      concurrentLines.map((_, lineIndex) =>
        services.speakTalkLine({ accountId: speakerB }, { sessionId: speakerBSessionId, turnId, lineIndex }),
      ),
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(3);
    for (const r of rejected) {
      expect(r.reason).toMatchObject({ code: "conflict", message: "voice_quota_exceeded" });
    }

    // Only the winning request reached the synthesiser, and Postgres usage never exceeded allowanceSeconds.
    expect(mockSynthCalls).toHaveLength(1);
    expect(await ttsSecondsToday(speakerB)).toBe(allowanceSeconds);
  });

  it("allows an invited VIEWER with a whole-subject MEMORIAL_VOICE grant to play Talk voice live (Wave 14E / 0045)", async () => {
    const lineText = "We walked beside the river every Sunday morning.";
    const turnId = await seedCommittedSpeakTurn(session1Id, [lineText], 999);

    const res = await services.speakTalkLine({ accountId: viewer1 }, { sessionId: session1Id, turnId, lineIndex: 0 });
    expect(res.bytes.byteLength).toBeGreaterThan(44);
    expect(res.headers["x-ai-generated"]).toBe("true");
    expect(mockSynthCalls).toHaveLength(1);
    expect(await ttsSecondsToday(viewer1)).toBeGreaterThan(0);
  });
});
