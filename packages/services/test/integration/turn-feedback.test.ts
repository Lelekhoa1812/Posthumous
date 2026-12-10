import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

/**
 * Live Neon test-branch suite for per-answer feedback (`recordTurnFeedback`, migration 0054). Everything runs under
 * `withActor` and forced RLS; the owner connection only seeds fixtures. Checks that feedback is stored as a rating and
 * a closed-list reason only, that a rating can be replaced, that only the session's viewer can rate a committed turn,
 * and that nobody can read another viewer's rows.
 */
describe.skipIf(!runIntegration)("turn feedback (Neon test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let helpers: typeof import("./helpers");

  let viewer: string;
  let stranger: string;
  let sessionId: string;
  const committedRequest = randomUUID();
  const processingRequest = randomUUID();

  async function rows(accountId: string): Promise<Array<{ rating: string; reason: string | null; viewer_id: string }>> {
    return db.withActor({ accountId }, async (tx) => {
      const res = await db.sql<{ rating: string; reason: string | null; viewer_id: string }>`
        select rating, reason, viewer_id from turn_feedback where session_id = ${sessionId}::uuid
      `.execute(tx);
      return res.rows;
    });
  }

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();

    const owner = await helpers.fixtureAccount(helpers.fixtureIdent("tf-owner", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("tf-viewer", run));
    stranger = await helpers.fixtureAccount(helpers.fixtureIdent("tf-stranger", run));
    await helpers.attestAdult(owner);
    const workspaceId = (await services.createWorkspace({ accountId: owner }, { name: `Feedback ${run}` })).id;
    const subjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: `Feedback Subject ${run}`, locale: "en" })).id;

    await db.withOwner(async (tx) => {
      const subject = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();
      const session = await tx
        .insertInto("sessions")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          viewer_id: viewer,
          policy_epoch: subject.policy_epoch,
          requested_mode: "MEMORIAL_TEXT",
          effective_mode: "MEMORIAL_TEXT",
          expires_at: new Date(Date.now() + 3_600_000),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      sessionId = session.id;
      for (const [seq, requestId, state] of [
        [1, committedRequest, "COMMITTED"],
        [2, processingRequest, "PROCESSING"],
      ] as const) {
        await tx
          .insertInto("turns")
          .values({
            workspace_id: workspaceId,
            session_id: sessionId,
            seq,
            request_id: requestId,
            generation_id: 1,
            input_text: "Tell me a story",
            response_class: "ANSWER",
            policy_epoch: subject.policy_epoch,
            state,
            ...(state === "COMMITTED" ? { committed_at: new Date() } : {}),
          })
          .execute();
      }
    });
  }, 120_000);

  afterAll(async () => {
    /* fixtures are unique per run and live on the test branch only */
  });

  it("stores a rating and a closed-list reason, and a second rating replaces the first", async () => {
    await services.recordTurnFeedback({ accountId: viewer }, { sessionId, requestId: committedRequest, rating: "NOT_RIGHT", reason: "WRONG_FACT" });
    expect(await rows(viewer)).toEqual([{ rating: "NOT_RIGHT", reason: "WRONG_FACT", viewer_id: viewer }]);
    await services.recordTurnFeedback({ accountId: viewer }, { sessionId, requestId: committedRequest, rating: "HELPFUL" });
    expect(await rows(viewer)).toEqual([{ rating: "HELPFUL", reason: null, viewer_id: viewer }]);
  });

  it("refuses a turn that is not committed and a session that is not the caller's, both as not found", async () => {
    await expect(
      services.recordTurnFeedback({ accountId: viewer }, { sessionId, requestId: processingRequest, rating: "HELPFUL" }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      services.recordTurnFeedback({ accountId: stranger }, { sessionId, requestId: committedRequest, rating: "NOT_RIGHT", reason: "OTHER" }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      services.recordTurnFeedback({ accountId: viewer }, { sessionId, requestId: "no-such-request", rating: "HELPFUL" }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("rejects a reason on a helpful rating and an unknown reason at the database", async () => {
    await expect(
      db.withActor({ accountId: viewer }, (tx) =>
        db.sql`select app.record_turn_feedback(${sessionId}::uuid, ${committedRequest}::text, 'HELPFUL', 'WRONG_FACT')`.execute(tx),
      ),
    ).rejects.toThrow();
    await expect(
      db.withActor({ accountId: viewer }, (tx) =>
        db.sql`select app.record_turn_feedback(${sessionId}::uuid, ${committedRequest}::text, 'NOT_RIGHT', 'because I said so')`.execute(tx),
      ),
    ).rejects.toThrow();
  });

  it("lets nobody read another viewer's feedback and gives the app role no direct write", async () => {
    expect(await rows(stranger)).toEqual([]);
    await expect(
      db.withActor({ accountId: viewer }, (tx) =>
        db.sql`insert into turn_feedback (workspace_id, session_id, turn_id, viewer_id, rating)
               select workspace_id, session_id, id, ${viewer}::uuid, 'HELPFUL' from turns where session_id = ${sessionId}::uuid limit 1`.execute(tx),
      ),
    ).rejects.toThrow();
  });
});
