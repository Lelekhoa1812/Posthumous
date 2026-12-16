import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Router, Reply } from "@posthumous/router";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);
const live = process.env.TALK_LIVE === "1";

if (runIntegration && testUrl) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);
const STORY = `The river market sold mangoes on Sunday mornings in 1968.`;
const QUESTION = "The river market sold mangoes on Sunday mornings in 1968";
const MODEL = "nim-nemotron-3.5-embed-8b-2048";

function fakeRouter(): Router & { calls: number; planCalls: number; planPrompts: string[] } {
  const router = {
    calls: 0,
    planCalls: 0,
    planPrompts: [] as string[],
    async complete(opts: { messages: { role: string; content: unknown }[]; schemaName?: string }): Promise<Reply> {
      router.calls += 1;
      if (opts.schemaName === "answer_plan") {
        router.planCalls += 1;
        router.planPrompts.push(String(opts.messages.find((message) => message.role === "user")?.content ?? ""));
      }
      const user = opts.messages.find((message) => message.role === "user");
      const content = String(user?.content ?? "");
      let payload: unknown;
      if (opts.schemaName === "relevance") {
        // Test-only fake relevance response; talk.ts + turn.ts fail closed when provider !== "gemini" and no verdict returns.
        const ids = [...content.matchAll(/^id=([^\s]+)/gm)].map((m) => m[1]!);
        payload = {
          results: (ids.length ? ids : ["p1"]).map((id) => ({ id, verdict: "answers", reason: "fake test relevance match" })),
          combinedVerdict: "answers",
        };
      } else if (opts.schemaName === "claim_verification" || opts.schemaName === "entailment") {
        const ids = [...content.matchAll(/^id=([^\s]+)/gm)].map((m) => m[1]!);
        payload = {
          results: (ids.length ? ids : ["p1"]).map((id) => ({ id, entailed: true, reason: "exact quote" })),
        };
      } else {
        const match = content.match(/unitId=([0-9a-f-]{36})[\s\S]*?<<EVIDENCE [^>\n]+>>\n([\s\S]*?)\n<<END /i);
        const unitId = match?.[1];
        const quote = match?.[2]?.trim();
        payload =
          unitId && quote
            ? {
                outcome: "ANSWER",
                clipUnitId: null,
                propositions: [
                  {
                    id: "p1",
                    text: quote,
                    kind: "DIRECT",
                    support: [{ unitId, quote }],
                    claimIds: [],
                    directQuote: true,
                  },
                ],
              }
            : { outcome: "ABSTAIN", clipUnitId: null, propositions: [] };
      }
      return {
        text: JSON.stringify(payload),
        json: payload,
        model: "fake-talk-model",
        provider: "fake",
        keyFp: "fake",
        finishReason: "stop",
        usage: {},
        attempts: [],
        elapsedMs: 1,
        ttftMs: 1,
      };
    },
    async *stream() {
      yield { type: "done" as const };
    },
  };
  return router;
}

describe.skipIf(!runIntegration)("talk room on the test branch", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let owner = "";
  let viewer = "";
  let subjectId = "";
  let workspaceId = "";
  let segmentId = "";
  let unitId = "";
  let audienceId = "";
  const router = fakeRouter();

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    if (!live) {
      services.configureTalkRuntimeForTests({
        router,
        embedQuery: async () => null,
      });
    }
    owner = await helpers.fixtureAccount(helpers.fixtureIdent("talk-owner", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("talk-viewer", run));
    const { sql, withActor, withOwner } = db;
    workspaceId = await withActor({ accountId: owner }, async (tx) =>
      (await sql<{ id: string }>`select app.create_workspace(${`Talk ${run}`}) as id`.execute(tx)).rows[0]!.id,
    );
    const seeded = await withOwner(async (tx) => {
      const subject = (
        await tx
          .insertInto("subjects")
          .values({
            workspace_id: workspaceId,
            display_name: `Talk fixture ${run}`,
            is_fixture: true,
            owner_account_id: owner,
            locale: "en",
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      await tx
        .insertInto("memberships")
        .values([
          { workspace_id: workspaceId, account_id: owner, subject_id: subject, role: "OWNER", granted_by: owner },
          { workspace_id: workspaceId, account_id: viewer, subject_id: subject, role: "VIEWER", granted_by: owner },
        ])
        .execute();
      const audience = (
        await tx
          .insertInto("audiences")
          .values({ workspace_id: workspaceId, subject_id: subject, name: `family ${run}` })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      await tx
        .insertInto("audience_members")
        .values({ audience_id: audience, workspace_id: workspaceId, account_id: viewer })
        .execute();
      const asset = (
        await tx
          .insertInto("assets")
          .values({
            workspace_id: workspaceId,
            subject_id: subject,
            uploader_id: owner,
            kind: "TEXT",
            rights_assertion: "owner",
            state: "APPROVED",
            audience_id: audience,
            source_origin: "FIXTURE",
            source_date_text: "1968",
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      await tx
        .insertInto("asset_versions")
        .values({
          workspace_id: workspaceId,
          asset_id: asset,
          version: 1,
          metadata_json: { title: `Sunday market ${run}` },
        })
        .execute();
      const derivative = (
        await tx
          .insertInto("derivatives")
          .values({
            workspace_id: workspaceId,
            subject_id: subject,
            asset_id: asset,
            kind: "TEXT_EXTRACT",
            pipeline_version: "talk-b06d",
            params_sha256: "talk-b06d",
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      const segment = (
        await tx
          .insertInto("segments")
          .values({
            workspace_id: workspaceId,
            subject_id: subject,
            derivative_id: derivative,
            asset_id: asset,
            seq: 1,
            kind: "PARAGRAPH",
            native_text: STORY,
            audience_id: audience,
            review_state: "APPROVED",
            authored_by_subject: true,
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      const snapshot = (
        await tx
          .insertInto("snapshots")
          .values({
            workspace_id: workspaceId,
            subject_id: subject,
            version: 1,
            policy_version: "talk-b06d",
            status: "PUBLISHED",
            embedding_model_id: MODEL,
            published_at: new Date(),
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      const unit = (
        await tx
          .insertInto("retrieval_units")
          .values({
            workspace_id: workspaceId,
            subject_id: subject,
            snapshot_id: snapshot,
            unit_kind: "SEGMENT_WINDOW",
            source_segment_ids: [segment],
            claim_ids: [],
            text: STORY,
            language: "en",
            audience_id: audience,
            sensitivity: "NORMAL",
            state: "ACTIVE",
            authored_by_subject: true,
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      await tx.updateTable("subjects").set({ active_snapshot_id: snapshot }).where("id", "=", subject).execute();
      return { subject, segment, unit, audience };
    });
    subjectId = seeded.subject;
    segmentId = seeded.segment;
    unitId = seeded.unit;
    audienceId = seeded.audience;
    await withOwner((tx) =>
      tx
        .insertInto("grants")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          grantee_account_id: viewer,
          action: "MEMORIAL_TEXT",
          audience_id: seeded.audience,
          granted_by: owner,
        })
        .execute(),
    );
  }, 120_000);

  // Put the real clock back after the test that pins it.
  afterEach(() => services.resetSpeculationForTests());

  afterAll(async () => {
    if (!db || !subjectId) return;
    const { sql, withOwner } = db;
    await withOwner(async (tx) => {
      await sql`delete from session_events where session_id in (select id from sessions where subject_id = ${subjectId})`.execute(tx);
      await sql`delete from turn_steps where turn_id in (select t.id from turns t join sessions s on s.id = t.session_id where s.subject_id = ${subjectId})`.execute(tx);
      await sql`delete from turns where session_id in (select id from sessions where subject_id = ${subjectId})`.execute(tx);
      await sql`delete from sessions where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from unit_embeddings where unit_id in (select id from retrieval_units where subject_id = ${subjectId})`.execute(tx);
      await sql`delete from retrieval_units where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from segments where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from derivatives where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from asset_versions where asset_id in (select id from assets where subject_id = ${subjectId})`.execute(tx);
      await sql`delete from assets where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from grants where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from audience_members where audience_id in (select id from audiences where subject_id = ${subjectId})`.execute(tx);
      await sql`delete from audiences where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from outbox where workspace_id = ${workspaceId}`.execute(tx);
      await sql`delete from memberships where workspace_id = ${workspaceId}`.execute(tx);
      await sql`update subjects set active_snapshot_id = null where id = ${subjectId}`.execute(tx);
      await sql`delete from snapshots where subject_id = ${subjectId}`.execute(tx);
      await sql`delete from subjects where id = ${subjectId} and is_fixture = true`.execute(tx);
      if (workspaceId) await sql`delete from workspaces where id = ${workspaceId}`.execute(tx);
    });
    services?.configureTalkRuntimeForTests({});
    await db.closeDb();
  });

  it("lets the owner open talk and read a source from the answer", async () => {
    const gate = await services.getTalkGate({ accountId: owner }, { subjectId });
    expect(gate.state).toBe("open");
    const opened = await services.openTalk({ accountId: owner }, subjectId, { locale: "en" });
    // The empty room offers the titled story as an opening question, naming a unit the owner may see.
    expect(opened.starters).toContainEqual({ text: `Ask about “Sunday market ${run}”.`, unitId: expect.any(String) });
    const requestId = randomUUID();
    const started = Date.now();
    const answer = await services.runTalkTurn({ accountId: owner }, opened.sessionId, {
      requestId,
      text: QUESTION,
      locale: "en",
    });
    const elapsed = Date.now() - started;
    console.info("owner turn ms", elapsed);
    expect(answer.outcome === "ANSWER" || answer.outcome === "PARTIAL").toBe(true);
    expect(answer.lines.some((line) => line.sources.some((source) => source.unitId === unitId))).toBe(true);
    const source = answer.lines.flatMap((line) => line.sources).find((item) => item.unitId === unitId);
    expect(source?.excerpt.toLowerCase()).toContain("mangoes");
    if (!source) throw new Error("cited source missing from answer");
    const detail = await services.readTalkSource(
      { accountId: owner },
      opened.sessionId,
      unitId,
      { charStart: source.charStart, charEnd: source.charEnd },
      "en",
    );
    expect(detail.excerpt.toLowerCase()).toContain("mangoes");
    expect(detail.label.toLowerCase()).toContain("sunday market");
    expect(elapsed).toBeLessThan(55_000);
    if (!live) {
      expect(router.calls).toBeGreaterThan(0);
      const calls = router.calls;
      const replay = await services.runTalkTurn({ accountId: owner }, opened.sessionId, {
        requestId,
        text: QUESTION,
        locale: "en",
      });
      expect(router.calls).toBe(calls);
      expect(replay.lines.some((line) => line.sources.some((source) => source.excerpt.toLowerCase().includes("mangoes")))).toBe(true);
      // B06d: a replay reads the stored speech plan, so its voice flags match the first answer exactly.
      expect(replay.lines.map((line) => line.voice)).toEqual(answer.lines.map((line) => line.voice));
    }
  }, 120_000);

  it("answers a question that opens with a greeting instead of giving a warm quote (C-G17)", async () => {
    const opened = await services.openTalk({ accountId: owner }, subjectId, { locale: "en" });
    const answer = await services.runTalkTurn({ accountId: owner }, opened.sessionId, {
      requestId: randomUUID(),
      text: `Hi Grandma, ${QUESTION.charAt(0).toLowerCase()}${QUESTION.slice(1)}?`,
      locale: "en",
    });
    expect(answer.outcome === "ANSWER" || answer.outcome === "PARTIAL").toBe(true);
    expect(answer.lines.some((line) => line.sources.some((source) => source.unitId === unitId))).toBe(true);
  });

  it("plans during the end-of-turn pause and the real turn reuses that plan (C-G14)", async () => {
    // This test is about reuse. The 12 s expiry has its own unit test (talk-speculate.test.ts), and on a runner far from the
    // database (US runner, Singapore project) a real turn reaches the lookup after the TTL, so pin the clock here.
    const pinned = Date.now();
    services.resetSpeculationForTests(() => pinned);
    const opened = await services.openTalk({ accountId: owner }, subjectId, { locale: "en" });
    const pending: Promise<unknown>[] = [];
    const partial = QUESTION.toLowerCase();
    const warmStarted = Date.now();
    await services.speculateTalkTurn({ accountId: owner }, opened.sessionId, { text: partial, locale: "en" }, { keepAlive: (p) => pending.push(p) });
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    const warmMs = Date.now() - warmStarted;
    const plansBefore = router.planCalls;
    const started = Date.now();
    const answer = await services.runTalkTurn({ accountId: owner }, opened.sessionId, { requestId: randomUUID(), text: `${QUESTION}?`, locale: "en" });
    const turnMs = Date.now() - started;
    console.info("speculation warm ms", warmMs, "turn after speculation ms", turnMs, services.speculationStats());
    if (!live && router.planPrompts.length >= 2) {
      // Fixture text only. Shows which planner prompt lines differ when the speculation missed.
      const [spec, turn] = router.planPrompts.slice(-2).map((text) => text.split("\n"));
      const diff = (spec ?? []).flatMap((line, i) => (line === turn?.[i] ? [] : [`${i}: ${line.slice(0, 160)} || ${(turn?.[i] ?? "").slice(0, 160)}`]));
      console.info("plan prompt diff", (spec ?? []).length, (turn ?? []).length, diff.slice(0, 8));
    }
    expect(services.speculationStats()).toMatchObject({ started: 1, hits: 1, misses: 0 });
    expect(answer.outcome === "ANSWER" || answer.outcome === "PARTIAL").toBe(true);
    expect(answer.lines.some((line) => line.sources.some((source) => source.unitId === unitId))).toBe(true);
    if (!live) expect(router.planCalls).toBe(plansBefore);
  });

  it("refuses a viewer until the memorial grant, then refuses again after revoke while the story stays", async () => {
    await db.withActor({ accountId: owner }, (tx) =>
      tx
        .updateTable("grants")
        .set({ revoked_at: new Date("2020-01-01T00:00:00.000Z") })
        .where("subject_id", "=", subjectId)
        .where("grantee_account_id", "=", viewer)
        .where("revoked_at", "is", null)
        .execute(),
    );
    await expect(services.openTalk({ accountId: viewer }, subjectId, { locale: "en" })).rejects.toMatchObject({
      code: "forbidden",
      message: "talk_closed",
    });
    await db.withOwner((tx) =>
      tx
        .insertInto("grants")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          grantee_account_id: viewer,
          action: "MEMORIAL_TEXT",
          audience_id: audienceId,
          granted_by: owner,
        })
        .execute(),
    );
    const opened = await services.openTalk({ accountId: viewer }, subjectId, { locale: "vi" });
    const answer = await services.runTalkTurn({ accountId: viewer }, opened.sessionId, {
      requestId: randomUUID(),
      text: QUESTION,
      locale: "vi",
    });
    expect(answer.lines.some((line) => line.sources.some((source) => source.unitId === unitId))).toBe(true);
    await db.withActor({ accountId: owner }, (tx) =>
      tx
        .updateTable("grants")
        .set({ revoked_at: new Date() })
        .where("subject_id", "=", subjectId)
        .where("grantee_account_id", "=", viewer)
        .where("revoked_at", "is", null)
        .execute(),
    );
    await expect(services.openTalk({ accountId: viewer }, subjectId, { locale: "en" })).rejects.toMatchObject({
      message: "talk_closed",
    });
    const story = await db.withActor({ accountId: viewer }, (tx) =>
      tx.selectFrom("segments").select("native_text").where("id", "=", segmentId).execute(),
    );
    expect(story.map((row) => row.native_text)).toEqual([STORY]);
  });
});
