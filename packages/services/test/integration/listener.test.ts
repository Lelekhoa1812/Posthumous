import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);

if (runIntegration && testUrl) {
  if (process.env.NEON_POSTGRES_URL && testUrl === process.env.NEON_POSTGRES_URL) {
    throw new Error("NEON_POSTGRES_URL_TEST must not equal NEON_POSTGRES_URL");
  }
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

/**
 * Live Neon test-branch suite for what listeners' words reach whom (migration 0059). The owner connection only seeds
 * fixtures; every read runs under `withActor` and forced RLS.
 */
describe.skipIf(!runIntegration)("listener signals and visit memory (Neon test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");

  let owner: string;
  let viewer: string;
  let workspaceId: string;
  let subjectId: string;
  let firstVisit: string;
  let secondVisit: string;
  let oldSession: string;

  const flagged = `flagged-${run}`;
  const gap = `gap-${run}`;

  async function addSession(keeperNotice: boolean, ageMs: number): Promise<string> {
    return db.withOwner(async (tx) => {
      const subject = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();
      const row = await tx
        .insertInto("sessions")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          viewer_id: viewer,
          policy_epoch: subject.policy_epoch,
          requested_mode: "MEMORIAL_TEXT",
          effective_mode: "MEMORIAL_TEXT",
          keeper_notice: keeperNotice,
          created_at: new Date(Date.now() - ageMs),
          expires_at: new Date(Date.now() + 3_600_000),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return row.id;
    });
  }

  async function addTurn(sessionId: string, seq: number, requestId: string, text: string, responseClass: string, shown: boolean): Promise<void> {
    await db.withOwner(async (tx) => {
      const subject = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();
      await tx
        .insertInto("turns")
        .values({
          workspace_id: workspaceId,
          session_id: sessionId,
          seq,
          request_id: requestId,
          generation_id: 1,
          input_text: text,
          response_class: responseClass,
          // Stored quote first, retold sentence appended (ADR 0016 §12); everyone is shown the retold one first.
          output_envelope: JSON.stringify({ envelope: { utterances: [{ text: "I moved to Huế." }, { text: "She moved to Huế.", retold: true }] } }),
          policy_epoch: subject.policy_epoch,
          state: "COMMITTED",
          committed_at: new Date(),
          shown_to_keeper: shown,
        })
        .execute();
    });
  }

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();

    owner = await helpers.fixtureAccount(helpers.fixtureIdent("ls-owner", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("ls-viewer", run));
    await helpers.attestAdult(owner);
    workspaceId = (await services.createWorkspace({ accountId: owner }, { name: `Signals ${run}` })).id;
    subjectId = (await services.createSubject({ accountId: owner }, { workspaceId, displayName: `Signals Subject ${run}`, locale: "en" })).id;
    await db.withOwner(async (tx) => {
      await tx.insertInto("memberships").values({ workspace_id: workspaceId, account_id: viewer, subject_id: subjectId, role: "VIEWER", granted_by: owner }).execute();
    });

    oldSession = await addSession(false, 3 * 3_600_000);
    firstVisit = await addSession(true, 2 * 3_600_000);
    await addTurn(oldSession, 1, `old-${run}`, "Said before the notice existed", "ABSTAIN", false);
    await addTurn(firstVisit, 1, flagged, "When did you move to Huế?", "ANSWER", false);
    await addTurn(firstVisit, 2, gap, "Who was your first teacher?", "ABSTAIN", true);
    await addTurn(firstVisit, 3, `social-${run}`, "Thank you", "NEUTRAL", false);
    await addTurn(firstVisit, 4, `safety-${run}`, "A question that got a safety reply", "BLOCK", false);
    await addTurn(oldSession, 2, `unwarned-${run}`, "Asked before the notice existed", "ANSWER", false);
  }, 180_000);

  it("shows nothing to the owner of a living person's memorial, and the questions once the person has died", async () => {
    expect(await services.keeperSignals({ accountId: owner }, subjectId)).toEqual([]);
    await db.withOwner(async (tx) => {
      await tx.updateTable("subjects").set({ deceased_attested_at: new Date(), deceased_attested_by: owner }).where("id", "=", subjectId).execute();
    });
    expect((await services.keeperSignals({ accountId: owner }, subjectId)).length).toBe(1);
  });

  it("never shares a safety reply, or a turn from a session that showed no notice", async () => {
    for (const [sessionId, requestId] of [[firstVisit, `safety-${run}`], [oldSession, `unwarned-${run}`]] as const) {
      await services.recordTurnFeedback({ accountId: viewer }, { sessionId, requestId, rating: "NOT_RIGHT", reason: "UPSETTING", share: true });
    }
    expect((await services.keeperSignals({ accountId: owner }, subjectId)).map((s) => s.kind)).toEqual(["UNANSWERED"]);
  });

  it("shows the keeper an unanswered question but no rating the listener did not share", async () => {
    await services.recordTurnFeedback({ accountId: viewer }, { sessionId: firstVisit, requestId: flagged, rating: "NOT_RIGHT", reason: "WRONG_FACT" });
    const signals = await services.keeperSignals({ accountId: owner }, subjectId);
    expect(signals.map((s) => [s.kind, s.question])).toEqual([["UNANSWERED", "Who was your first teacher?"]]);
  });

  it("shows a shared 'not right' rating with its answer, and takes it back when the rating changes", async () => {
    await services.recordTurnFeedback({ accountId: viewer }, { sessionId: firstVisit, requestId: flagged, rating: "NOT_RIGHT", reason: "WRONG_FACT", share: true });
    const flaggedSignal = (await services.keeperSignals({ accountId: owner }, subjectId)).find((s) => s.kind === "NOT_RIGHT");
    expect(flaggedSignal).toMatchObject({ question: "When did you move to Huế?", answer: ["She moved to Huế.", "I moved to Huế."], reason: "WRONG_FACT" });
    await services.recordTurnFeedback({ accountId: viewer }, { sessionId: firstVisit, requestId: flagged, rating: "HELPFUL", share: true });
    expect((await services.keeperSignals({ accountId: owner }, subjectId)).map((s) => s.kind)).toEqual(["UNANSWERED"]);
  });

  it("returns nothing to someone who does not keep the memorial", async () => {
    expect(await services.keeperSignals({ accountId: viewer }, subjectId)).toEqual([]);
  });

  it("prompts the keeper with the unanswered question first", async () => {
    expect(await services.storyPrompt({ accountId: owner }, subjectId, "en")).toEqual({ source: "asked", question: "Who was your first teacher?" });
    const forViewer = await services.storyPrompt({ accountId: viewer }, subjectId, "en");
    expect(forViewer?.source).toBe("topic");
  });

  it("remembers only after the listener turns it on, and forgets when turned off", async () => {
    secondVisit = await addSession(true, 0);
    expect(await services.visitMemory({ accountId: viewer }, secondVisit)).toEqual({ remember: false, earlier: [] });

    await services.setVisitMemory({ accountId: viewer }, firstVisit, true);
    await services.setVisitMemory({ accountId: viewer }, secondVisit, true);
    const remembered = await services.visitMemory({ accountId: viewer }, secondVisit);
    expect(remembered.remember).toBe(true);
    // Questions about their life, newest first; the thank-you and the pre-memory visit are not used.
    expect(remembered.earlier).toEqual(["Who was your first teacher?", "When did you move to Huế?"]);

    expect(await services.setVisitMemory({ accountId: viewer }, secondVisit, false)).toEqual({ remember: false, earlier: [] });
    await services.setVisitMemory({ accountId: viewer }, secondVisit, true);
    expect((await services.visitMemory({ accountId: viewer }, secondVisit)).earlier).toEqual([]);
  });

  it("refuses another account's session", async () => {
    await expect(services.visitMemory({ accountId: owner }, firstVisit)).rejects.toMatchObject({ code: "not_found" });
    await expect(services.setVisitMemory({ accountId: owner }, firstVisit, false)).rejects.toMatchObject({ code: "not_found" });
  });
});
