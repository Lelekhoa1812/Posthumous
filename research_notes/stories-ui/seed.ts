/**
 * Loads a fixture memorial for the signed-in keeper on the Neon test branch.
 * Uses the same test-named extraction seam as the stories integration test.
 * Prints only the new subject id.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import type { Reply, Router } from "@posthumous/router";

const talkSubject = "01a230e0-4132-75f3-aa7c-8c0d64a10bad";
const idFile = new URL("./subject-id.txt", import.meta.url);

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
    return {
      text: JSON.stringify({ claims }),
      json: { claims },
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
    const vector = Array.from({ length: 2048 }, () => 0);
    vector[0] = 0.05;
    vector[index % 2048] = 0.2;
    return vector;
  });
}

async function removeFixture(
  db: {
    withOwner: <T>(fn: (tx: {
      selectFrom: (table: "subjects") => {
        select: (cols: string[]) => { where: (col: string, op: string, value: string) => { execute: () => Promise<Array<{ id: string; workspace_id: string }>> } };
      };
      deleteFrom: (table: string) => { where: (col: string, op: string, value: string) => { execute: () => Promise<unknown> } };
    }) => Promise<T>) => Promise<T>;
  },
  name: string,
): Promise<void> {
  const rows = await db.withOwner((tx) =>
    tx.selectFrom("subjects").select(["id", "workspace_id"]).where("display_name", "=", name).execute(),
  );
  for (const row of rows) {
    await db.withOwner(async (tx) => {
      await tx.deleteFrom("memberships").where("workspace_id", "=", row.workspace_id).execute();
      await tx.deleteFrom("subjects").where("id", "=", row.id).execute();
      await tx.deleteFrom("workspaces").where("id", "=", row.workspace_id).execute();
    });
  }
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? "prepare";
  const db = await import("../../packages/db/src/index.ts");
  const services = await import("../../packages/services/src/index.ts");
  services.configureStoriesRuntimeForTests({ router: fakeClaimRouter(), embed: storiesFixtureVectors });
  const owner = await db.withOwner((tx) =>
    tx.selectFrom("subjects").select("owner_account_id").where("display_name", "=", "Talk fixture 7k2").executeTakeFirst(),
  );
  const actor = { accountId: owner?.owner_account_id ?? "" };
  if (mode !== "lookup" && !owner) throw new Error("keeper_missing");
  if (mode === "lookup") {
    const name = "Talk fixture 7k2";
    const subjects = await db.withOwner((tx) =>
      tx.selectFrom("subjects").select(["id", "is_fixture"]).where("display_name", "=", name).execute(),
    );
    const id = subjects[0]?.id ?? talkSubject;
    const roles = await db.withOwner((tx) =>
      tx.selectFrom("memberships").select(["role", "status"]).where("subject_id", "=", id).execute(),
    );
    console.log(JSON.stringify({ found: subjects.length, fixture: subjects.map((row) => row.is_fixture), roles }));
  } else if (mode === "prepare") {
    await removeFixture(db, "Stories fixture k4m");
    const subjectId = await db.withActor(actor, async (tx) => {
      const created = await db.sql<{ id: string }>`select app.create_workspace(${"Stories fixture k4m"}) as id`.execute(tx);
      const workspaceId = created.rows[0]?.id;
      if (!workspaceId) throw new Error("workspace_missing");
      const subject = await tx
        .insertInto("subjects")
        .values({
          workspace_id: workspaceId,
          display_name: "Stories fixture k4m",
          owner_account_id: actor.accountId,
          locale: "vi",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return subject.id;
    });
    const stories = [
      {
        title: "River school",
        text: "In 1978 I taught at the river school in Hue. The children arrived before the bell.",
        language: "en" as const,
        authorship: "SUBJECT" as const,
        sourceDateText: "around 1978",
      },
      {
        title: "Blue teapot",
        text: "My aunt kept a blue teapot on the top shelf. She poured tea every Sunday.",
        language: "en" as const,
        authorship: "CONTRIBUTOR" as const,
        authorRelation: "cousin",
      },
      {
        title: "Cây ổi",
        text: "Năm 1975, tôi trồng một cây ổi sau nhà. Mỗi mùa hè, cả nhà ăn ổi chín.",
        language: "vi" as const,
        authorship: "SUBJECT" as const,
        sourceDateText: "around 1975",
      },
    ];
    const phases: string[] = [];
    for (const story of stories) {
      const card = await services.submitStory(
        actor,
        subjectId,
        { ...story, audienceId: null, rightsConfirmed: true },
        { idempotencyKey: randomUUID() },
      );
      const after = await services.extractStory(actor, subjectId, card.assetId);
      phases.push(after.phase);
    }
    writeFileSync(idFile, subjectId);
    console.log(JSON.stringify({ subjectId: subjectId, phases }));
  } else {
    const subjectId = process.argv[3];
    if (!subjectId) throw new Error("subject_required");
    const review = await services.readStoryReview(actor, subjectId);
    for (const story of review.stories) {
      const family = story.authorship === "CONTRIBUTOR";
      const vietnamese = story.text.includes("ổi");
      await services.submitStoryReview(actor, subjectId, story.assetId, {
        approveText: true,
        claims: story.facts.map((fact) => ({
          claimId: fact.claimId,
          decision: vietnamese ? ("RESTRICT" as const) : ("APPROVE" as const),
          ...(family ? { correctedStatement: "She kept a blue teapot and poured tea on Sundays." } : {}),
        })),
      });
    }
    const preview = await services.buildStorySnapshot(actor, subjectId);
    if (preview.snapshotId && preview.integrityOk) {
      await services.publishStorySnapshot(actor, subjectId, preview.snapshotId);
    }
    console.log(JSON.stringify({ subjectId, integrityOk: preview.integrityOk, passages: preview.passages, facts: preview.facts, shared: Boolean(preview.snapshotId && preview.integrityOk) }));
  }
  services.configureStoriesRuntimeForTests({});
  await db.closeDb();
}

main().catch((err: unknown) => {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : "error";
  const safe = raw.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]").slice(0, 300);
  console.error(safe);
  process.exit(1);
});
