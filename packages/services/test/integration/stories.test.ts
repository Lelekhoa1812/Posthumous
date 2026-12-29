import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Reply, Router } from "@posthumous/router";
import { ServiceError } from "../../src/errors";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);
const hasStorage = Boolean(process.env.AWS_ENDPOINT_URL_S3);
const live = process.env.STORIES_LIVE === "1";

if (runIntegration && testUrl) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use the direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}
// CI holds only Neon test + Upstash secrets; locally a missing storage endpoint is a hard failure.
if (runIntegration && !hasStorage && !process.env.CI) throw new Error("AWS_ENDPOINT_URL_S3 required");

const run = randomUUID().slice(0, 8);
let dims = 2048;

function fakeClaimRouter(): Router {
  async function fakeClaimRouterComplete(opts: { messages: { role: string; content: unknown }[] }): Promise<Reply> {
    const user = opts.messages.find((message) => message.role === "user");
    const content = String(user?.content ?? "");
    const fenced = /<<<([A-Za-z0-9_]+)\n([\s\S]*?)\n\1>>>/.exec(content);
    const span = fenced?.[2]?.trim() ?? "";
    const authorship = /authorship:\s*(\w+)/.exec(content)?.[1] ?? "CONTRIBUTOR";
    const quote = span.length > 500 ? span.slice(0, 180) : span;
    const claims =
      quote.length < 2
        ? []
        : [
            {
              statement: quote.length > 400 ? quote.slice(0, 180) : quote,
              predicate: "recounted_event",
              object: { type: "literal", value: "memory" },
              quote,
              speaker: authorship === "SUBJECT" ? "SUBJECT" : "OTHER",
              polarity: "POSITIVE",
              modality: "ASSERTED",
              validFrom: null,
              validTo: null,
              timePrecision: "UNKNOWN",
              sensitivity: "NORMAL",
              entities: [],
            },
          ];
    const events = claims.length ? [{ title: "Something that happened", eventType: "memory", claimIndexes: [0] }] : [];
    const body = { claims, events };
    return {
      text: JSON.stringify(body),
      json: body,
      model: "fake-stories-model",
      provider: "fake",
      keyFp: "fake",
      finishReason: "stop",
      usage: {},
      attempts: [],
      elapsedMs: 1,
      ttftMs: 1,
    };
  }
  return {
    complete: fakeClaimRouterComplete,
    async *stream() {
      yield { type: "done" as const };
    },
  };
}

async function storiesFixtureVectors(inputs: string[]): Promise<number[][]> {
  return inputs.map((_, index) => {
    const vector = Array.from({ length: dims }, () => 0);
    vector[0] = 0.05;
    vector[index % dims] = 0.2;
    return vector;
  });
}

describe.skipIf(!runIntegration || !hasStorage)("keeper stories on the test branch", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let storage: typeof import("@posthumous/storage");
  let owner = "";
  let contributor = "";
  let viewer = "";
  let workspaceId = "";
  let subjectId = "";
  const objectKeys: string[] = [];

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    storage = await import("@posthumous/storage");
    if (!live) {
      services.configureStoriesRuntimeForTests({ router: fakeClaimRouter(), embed: storiesFixtureVectors });
    }
    owner = await helpers.fixtureAccount(helpers.fixtureIdent("stories-owner", run));
    contributor = await helpers.fixtureAccount(helpers.fixtureIdent("stories-contributor", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("stories-viewer", run));
    await helpers.attestAdult(owner);
    await helpers.attestAdult(contributor);
    await helpers.attestAdult(viewer);
    workspaceId = await db.withActor({ accountId: owner }, async (tx) => {
      const created = await db.sql<{ id: string }>`select app.create_workspace(${`Stories ${run}`}) as id`.execute(tx);
      return created.rows[0]!.id;
    });
    subjectId = await db.withActor({ accountId: owner }, async (tx) => {
      const subject = await tx
        .insertInto("subjects")
        .values({
          workspace_id: workspaceId,
          display_name: `Story Keeper ${run}`,
          is_fixture: true,
          owner_account_id: owner,
          locale: "vi",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await tx
        .insertInto("memberships")
        .values([
          { workspace_id: workspaceId, account_id: contributor, subject_id: subject.id, role: "CONTRIBUTOR", granted_by: owner, status: "ACTIVE" },
          { workspace_id: workspaceId, account_id: viewer, subject_id: subject.id, role: "VIEWER", granted_by: owner, status: "ACTIVE" },
        ])
        .execute();
      return subject.id;
    });
    const model = await db.withOwner((tx) =>
      tx.selectFrom("embedding_models").select(["dimensions"]).where("id", "=", "nim-nemotron-3.5-embed-8b-2048").executeTakeFirst(),
    );
    if (!model) throw new Error("embedding model missing on the test branch");
    dims = model.dimensions;
  }, 180_000);

  afterAll(async () => {
    services?.configureStoriesRuntimeForTests({});
    for (const key of objectKeys) {
      await storage?.deleteObjectWithReceipt({ key }).catch(() => undefined);
    }
    if (db && workspaceId) {
      await db
        .withOwner(async (tx) => {
          await tx.updateTable("subjects").set({ active_snapshot_id: null }).where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("unit_embeddings").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("retrieval_units").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("snapshot_members").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("eval_runs").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("snapshots").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("claim_edges").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("event_claims").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("events").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("claim_evidence").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("claims").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("review_items").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("segments").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("derivatives").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("asset_versions").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("workflow_jobs").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("assets").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("blobs").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("person_entities").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("memberships").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("subjects").where("workspace_id", "=", workspaceId).execute();
          await tx.deleteFrom("workspaces").where("id", "=", workspaceId).execute();
        })
        .catch(() => {
          console.info("stories_cleanup_failed", { workspaceId });
        });
    }
    await db?.closeDb();
  }, 180_000);

  it("adds, extracts, reviews, restricts and publishes for a keeper", async () => {
    const ownerActor = { accountId: owner };
    const stories = [
      {
        title: `River school ${run}`,
        text: "In 1978 I taught at the river school in Hue. The children arrived before the bell.",
        language: "en" as const,
        authorship: "SUBJECT" as const,
      },
      {
        title: `Blue teapot ${run}`,
        text: "My aunt kept a blue teapot on the top shelf. She poured tea every Sunday.",
        language: "en" as const,
        authorship: "CONTRIBUTOR" as const,
        authorRelation: "cousin",
      },
      {
        title: `Cay oi ${run}`,
        text: "Năm 1975, tôi trồng một cây ổi sau nhà. Mỗi mùa hè, cả nhà ăn ổi chín.",
        language: "vi" as const,
        authorship: "SUBJECT" as const,
      },
    ];
    const saved = [];
    for (const story of stories) {
      const card = await services.submitStory(ownerActor, subjectId, {
        ...story,
        audienceId: null,
        rightsConfirmed: true,
      });
      expect(card.phase === "reading" || card.phase === "ready").toBe(true);
      saved.push(card);
    }
    const keys = await db.withOwner((tx) => tx.selectFrom("blobs").select(["object_key"]).where("workspace_id", "=", workspaceId).execute());
    objectKeys.push(...keys.map((row) => row.object_key));

    for (const card of saved) {
      const after = await services.extractStory(ownerActor, subjectId, card.assetId);
      expect(after.phase).toBe("ready");
    }

    const review = await services.readStoryReview(ownerActor, subjectId);
    expect(review.stories).toHaveLength(3);
    const contributorStory = review.stories.find((story) => story.authorship === "CONTRIBUTOR");
    const vietnamese = review.stories.find((story) => story.text.includes("ổi"));
    const subjectStory = review.stories.find((story) => story.authorship === "SUBJECT" && story.text.includes("river school"));
    expect(contributorStory?.facts.every((fact) => fact.familyWords)).toBe(true);
    expect(vietnamese?.facts.length).toBeGreaterThan(0);
    expect(subjectStory?.facts.length).toBeGreaterThan(0);
    const decide = (story: typeof subjectStory) => (story!.events ?? []).map((event) => ({ eventId: event.eventId, decision: "APPROVE" as const }));
    expect(subjectStory!.events?.length).toBeGreaterThan(0);
    // An event nobody decided stops the save, like an undecided fact.
    await expect(
      services.submitStoryReview(ownerActor, subjectId, subjectStory!.assetId, {
        approveText: true,
        claims: subjectStory!.facts.map((fact) => ({ claimId: fact.claimId, decision: "APPROVE" as const })),
      }),
    ).rejects.toMatchObject({ message: "event_decision_missing" });

    await services.submitStoryReview(ownerActor, subjectId, subjectStory!.assetId, {
      approveText: true,
      claims: subjectStory!.facts.map((fact) => ({ claimId: fact.claimId, decision: "APPROVE" as const })),
      events: decide(subjectStory),
    });
    const corrected = await services.submitStoryReview(ownerActor, subjectId, contributorStory!.assetId, {
      approveText: true,
      claims: contributorStory!.facts.map((fact) => ({
        claimId: fact.claimId,
        decision: "APPROVE" as const,
        correctedStatement: "She kept a blue teapot and poured tea on Sundays.",
      })),
      events: decide(contributorStory),
    });
    expect(corrected.outcome).toBe("corrected");
    const hidden = await services.submitStoryReview(ownerActor, subjectId, vietnamese!.assetId, {
      approveText: true,
      claims: vietnamese!.facts.map((fact) => ({ claimId: fact.claimId, decision: "RESTRICT" as const })),
      events: decide(vietnamese),
    });
    expect(hidden.outcome).toBe("private");

    const rows = await db.withOwner((tx) =>
      tx
        .selectFrom("claims")
        .innerJoin("claim_evidence", "claim_evidence.claim_id", "claims.id")
        .innerJoin("segments", "segments.id", "claim_evidence.segment_id")
        .select(["claims.statement", "claims.assertion_kind", "claims.review_state", "segments.authored_by_subject", "segments.asset_id"])
        .where("claims.subject_id", "=", subjectId)
        .execute(),
    );
    expect(rows.some((row) => row.statement === "She kept a blue teapot and poured tea on Sundays." && row.assertion_kind === "THIRD_PARTY")).toBe(
      true,
    );
    expect(rows.some((row) => row.asset_id === contributorStory!.assetId && row.authored_by_subject)).toBe(false);
    expect(rows.some((row) => row.asset_id === subjectStory!.assetId && row.authored_by_subject && row.assertion_kind === "SUBJECT_DIRECT")).toBe(
      true,
    );
    expect(rows.some((row) => row.asset_id === vietnamese!.assetId && row.review_state === "RESTRICTED")).toBe(true);
    const eventRows = await db.withOwner((tx) =>
      tx
        .selectFrom("events")
        .innerJoin("event_claims", "event_claims.event_id", "events.id")
        .innerJoin("claims", "claims.id", "event_claims.claim_id")
        .select(["events.review_state", "claims.statement", "claims.review_state as claim_state"])
        .where("events.subject_id", "=", subjectId)
        .execute(),
    );
    // The corrected claim is linked to the event, and an event of a private fact is private whatever was ticked.
    expect(eventRows.some((row) => row.statement === "She kept a blue teapot and poured tea on Sundays." && row.review_state === "APPROVED")).toBe(true);
    expect(eventRows.filter((row) => row.claim_state === "RESTRICTED").every((row) => row.review_state === "RESTRICTED")).toBe(true);
    expect(eventRows.some((row) => row.review_state === "RESTRICTED")).toBe(true);

    const preview = await services.buildStorySnapshot(ownerActor, subjectId);
    expect(preview.integrityOk).toBe(true);
    expect(preview.passages).toBeGreaterThan(0);
    expect(preview.snapshotId).toBeTruthy();
    await services.publishStorySnapshot(ownerActor, subjectId, preview.snapshotId!);
    const active = await db.withOwner((tx) =>
      tx.selectFrom("subjects").select(["active_snapshot_id"]).where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    expect(active.active_snapshot_id).toBe(preview.snapshotId);
    const published = await db.withOwner((tx) =>
      tx.selectFrom("snapshots").select(["status"]).where("id", "=", preview.snapshotId!).executeTakeFirstOrThrow(),
    );
    expect(published.status).toBe("PUBLISHED");

    await expect(services.publishStorySnapshot({ accountId: contributor }, subjectId, preview.snapshotId!)).rejects.toBeInstanceOf(ServiceError);
    await expect(services.publishStorySnapshot({ accountId: contributor }, subjectId, preview.snapshotId!)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(services.getStoryDesk({ accountId: viewer }, subjectId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(services.submitStory({ accountId: viewer }, subjectId, {
      text: "A viewer must not add this story.",
      language: "en",
      authorship: "SUBJECT",
      audienceId: null,
      rightsConfirmed: true,
    })).rejects.toMatchObject({ code: "forbidden" });

    const kept = rows.find((row) => row.asset_id === subjectStory!.assetId && row.review_state === "APPROVED");
    expect(kept).toBeTruthy();
  }, 180_000);
});
