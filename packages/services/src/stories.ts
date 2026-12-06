import {
  AddStoryRequestSchema,
  STORY_ADD_ROLES,
  STORY_BATCH,
  STORY_PUBLISH_ROLES,
  STORY_REVIEW_ROLES,
  StoryCardSchema,
  StoryDeskSchema,
  StoryReviewRequestSchema,
  StoryReviewResultSchema,
  StorySnapshotPreviewSchema,
  SubmitStoryResponseSchema,
  mapReviewFacts,
  reviewOutcome,
  storyAccess,
  storyPhase,
  type AddStoryRequest,
  type ReviewFactViewBatch,
  type StoryCard,
  type StoryDesk,
  type StoryReviewDesk,
  type StoryReviewRequest,
  type StoryReviewResult,
  type StorySnapshotPreview,
  type SubmitStoryResponse,
} from "@posthumous/contracts";
import type { Tx } from "@posthumous/db";
import {
  MemoryError,
  buildSnapshot,
  routerEmbedder,
  runClaimExtraction,
  type PassageEmbedder,
} from "@posthumous/memory";
import { createRouter, RedisStateStore, type Router } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runRead } from "./execute";
import { addStory, decideStory, listReview, publishSnapshot, restrictClaim } from "./memory";
import type { ServiceActor, ServiceOpts } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADD = new Set<string>(STORY_ADD_ROLES);
const REVIEW = new Set<string>(STORY_REVIEW_ROLES);
const PUBLISH = new Set<string>(STORY_PUBLISH_ROLES);
const RIGHTS_ASSERTION = "The keeper confirmed these words may be kept for the family.";
const LIST_LIMIT = 30;

type StoriesRuntime = { router?: Router; embed?: PassageEmbedder };

let runtime: StoriesRuntime = {};
let sharedRouter: Router | null = null;
let sharedStore: RedisStateStore | null = null;

/** Tests inject a named fake. Production leaves this unset. */
export function configureStoriesRuntimeForTests(next: StoriesRuntime): void {
  if (process.env.NODE_ENV === "production") throw new ServiceError("invalid", "mock_adapter");
  runtime = next;
  sharedRouter = null;
}

function rejectInjected(): void {
  if (process.env.NODE_ENV === "production" && (runtime.router || runtime.embed)) {
    throw new ServiceError("invalid", "mock_adapter");
  }
}

function stateStore(): RedisStateStore {
  sharedStore ??= new RedisStateStore(redisKeyNamespace());
  return sharedStore;
}

function storiesRouter(): Router {
  rejectInjected();
  if (runtime.router) return runtime.router;
  sharedRouter ??= createRouter({ store: stateStore(), env: process.env as Record<string, string> });
  return sharedRouter;
}

function storiesEmbed(): PassageEmbedder {
  rejectInjected();
  if (runtime.embed) {
    if (/mock|fake|cassette/i.test(runtime.embed.name)) throw new ServiceError("invalid", "mock_adapter");
    return runtime.embed;
  }
  return routerEmbedder({ store: stateStore(), env: process.env as Record<string, string> });
}

function asService(err: unknown): never {
  if (err instanceof MemoryError) {
    const code = err.code === "not_found" || err.code === "forbidden" || err.code === "conflict" ? err.code : "invalid";
    throw new ServiceError(code, err.message);
  }
  throw err;
}

function assertUuid(value: string): void {
  if (!UUID_RE.test(value)) throw new ServiceError("invalid", "invalid_request");
}

function metaString(metadata: unknown, key: string): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

async function rolesFor(tx: Tx, accountId: string, subjectId: string): Promise<{ roles: Set<string>; workspaceId: string }> {
  const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", subjectId).executeTakeFirst();
  if (!subject) throw new ServiceError("not_found", "subject_not_found");
  const rows = await tx
    .selectFrom("memberships")
    .select(["role", "subject_id"])
    .where("account_id", "=", accountId)
    .where("workspace_id", "=", subject.workspace_id)
    .where("status", "=", "ACTIVE")
    .execute();
  const roles = new Set(rows.filter((row) => row.subject_id === null || row.subject_id === subjectId).map((row) => row.role));
  return { roles, workspaceId: subject.workspace_id };
}

async function allowAbac(err: unknown, roles: Set<string>, permitted: Set<string>): Promise<void> {
  if (!(err instanceof ServiceError)) throw err;
  const soft = err.message === "role_insufficient" || err.message === "not_assigned";
  if (soft && [...roles].some((role) => permitted.has(role))) return;
  throw err;
}

async function gate(
  tx: Tx,
  actor: ServiceActor,
  subjectId: string,
  kind: "enter" | "add" | "review" | "publish",
): Promise<{ roles: Set<string>; workspaceId: string; access: ReturnType<typeof storyAccess> }> {
  assertUuid(subjectId);
  const { roles, workspaceId } = await rolesFor(tx, actor.accountId, subjectId);
  const access = storyAccess([...roles]);
  const allowed = kind === "enter" ? access.enter : access[kind];
  if (!allowed) throw new ServiceError("forbidden", "role_insufficient");
  const action =
    kind === "publish"
      ? "manage_access"
      : kind === "review" || (kind === "enter" && !access.add)
        ? "review_evidence"
        : "contribute";
  const permitted = new Set(
    [...roles].filter((role) =>
      kind === "review" ? REVIEW.has(role) : ADD.has(role) || REVIEW.has(role) || PUBLISH.has(role),
    ),
  );
  try {
    await requireAbac(
      tx,
      actor.accountId,
      subjectId,
      action,
      {
        action: `story.${kind}`,
        targetType: "subject",
        targetId: subjectId,
        traceId: actor.traceId,
      },
      kind === "publish" ? undefined : { assigned: true },
    );
  } catch (err) {
    if (kind === "publish") throw err;
    await allowAbac(err, roles, permitted);
  }
  return { roles, workspaceId, access };
}

type AssetRow = { id: string; state: string; created_at: Date | string; uploader_id: string | null };

async function cardsFor(tx: Tx, subjectId: string, assets: AssetRow[]): Promise<StoryCard[]> {
  if (assets.length === 0) return [];
  const ids = assets.map((asset) => asset.id);
  const versions = await tx
    .selectFrom("asset_versions")
    .select(["id", "asset_id", "version", "metadata_json"])
    .where("asset_id", "in", ids)
    .orderBy("version", "desc")
    .execute();
  const latest = new Map<string, (typeof versions)[number]>();
  for (const version of versions) {
    if (!latest.has(version.asset_id)) latest.set(version.asset_id, version);
  }
  const jobs = await tx
    .selectFrom("workflow_jobs")
    .select(["state", "idempotency_key"])
    .where("subject_id", "=", subjectId)
    .where("type", "=", "extract_claims")
    .execute();
  return assets.map((asset) => {
    const version = latest.get(asset.id);
    const job = version ? jobs.find((row) => row.idempotency_key.startsWith(`${version.id}:`)) : undefined;
    const authorship = metaString(version?.metadata_json, "authorship");
    return StoryCardSchema.parse({
      assetId: asset.id,
      title: metaString(version?.metadata_json, "title"),
      phase: storyPhase(asset.state, job?.state ?? null),
      authorship: authorship === "SUBJECT" || authorship === "CONTRIBUTOR" ? authorship : null,
      language: metaString(version?.metadata_json, "language"),
    });
  });
}

function countsOf(cards: StoryCard[]): StoryDesk["counts"] {
  const counts = { failed: 0, ready: 0, reading: 0, kept: 0, leftOut: 0 };
  for (const card of cards) {
    if (card.phase === "failed") counts.failed += 1;
    else if (card.phase === "ready") counts.ready += 1;
    else if (card.phase === "reading") counts.reading += 1;
    else if (card.phase === "kept") counts.kept += 1;
    else counts.leftOut += 1;
  }
  return counts;
}

export async function getStoryDesk(actor: ServiceActor, subjectId: string): Promise<StoryDesk> {
  return runRead(actor, async ({ tx }) => {
    const { access } = await gate(tx, actor, subjectId, "enter");
    const assets = await tx
      .selectFrom("assets")
      .select(["id", "state", "created_at", "uploader_id"])
      .where("subject_id", "=", subjectId)
      .where("kind", "in", ["TEXT", "CAPTURE_RESPONSE"])
      .where("state", "not in", ["DELETED", "DELETION_PENDING"])
      .orderBy("created_at", "desc")
      .execute();
    const mineOnly = access.add && !access.review && !access.publish;
    const visible = mineOnly ? assets.filter((asset) => asset.uploader_id === actor.accountId) : assets;
    const cards = await cardsFor(tx, subjectId, visible);
    const counts = countsOf(cards);
    const attention = cards.find((card) => card.phase === "failed") ?? cards.find((card) => card.phase === "reading") ?? null;
    const audiences = access.add
      ? await tx
          .selectFrom("audiences")
          .select(["id", "name"])
          .where("subject_id", "=", subjectId)
          .where("status", "=", "ACTIVE")
          .orderBy("name", "asc")
          .execute()
      : [];
    const subject = await tx.selectFrom("subjects").select(["active_snapshot_id"]).where("id", "=", subjectId).executeTakeFirst();
    const hidden = await tx
      .selectFrom("claims")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("subject_id", "=", subjectId)
      .where("review_state", "=", "RESTRICTED")
      .executeTakeFirst();
    return StoryDeskSchema.parse({
      stories: cards.slice(0, LIST_LIMIT),
      audiences,
      access,
      counts,
      attentionAssetId: attention?.assetId ?? null,
      shared: Boolean(subject?.active_snapshot_id),
      privateFacts: Number(hidden?.n ?? 0),
    });
  });
}

export async function readStoryCard(actor: ServiceActor, subjectId: string, assetId: string): Promise<StoryCard> {
  assertUuid(assetId);
  return runRead(actor, async ({ tx }) => {
    const { access } = await gate(tx, actor, subjectId, "enter");
    const asset = await tx
      .selectFrom("assets")
      .select(["id", "state", "created_at", "uploader_id", "kind"])
      .where("id", "=", assetId)
      .where("subject_id", "=", subjectId)
      .executeTakeFirst();
    if (!asset || (asset.kind !== "TEXT" && asset.kind !== "CAPTURE_RESPONSE")) throw new ServiceError("not_found", "story_not_found");
    if (access.add && !access.review && !access.publish && asset.uploader_id !== actor.accountId) {
      throw new ServiceError("not_found", "story_not_found");
    }
    const [card] = await cardsFor(tx, subjectId, [asset]);
    if (!card) throw new ServiceError("not_found", "story_not_found");
    return card;
  });
}

export async function submitStory(
  actor: ServiceActor,
  subjectId: string,
  input: AddStoryRequest,
  opts?: ServiceOpts,
): Promise<SubmitStoryResponse> {
  const body = AddStoryRequestSchema.parse({ ...input, audienceId: input.audienceId ?? null });
  const authorRelation = body.authorship === "CONTRIBUTOR" ? body.authorRelation : undefined;
  const workspaceId = await runRead(actor, async ({ tx }) => (await gate(tx, actor, subjectId, "add")).workspaceId);
  const stored = await addStory(
    actor,
    {
      workspaceId,
      subjectId,
      text: body.text,
      language: body.language,
      authorship: body.authorship,
      audienceId: body.audienceId,
      rightsAssertion: RIGHTS_ASSERTION,
      origin: "TYPED",
      sourceDatePrecision: "UNKNOWN",
      ...(body.title ? { title: body.title } : {}),
      ...(authorRelation ? { authorRelation } : {}),
      ...(body.sourceDateText ? { sourceDateText: body.sourceDateText } : {}),
    },
    opts,
  );
  const card = await readStoryCard(actor, subjectId, stored.assetId);
  return SubmitStoryResponseSchema.parse({ ...card, replayed: stored.replayed });
}

/**
 * The add path only inserts a PENDING extract_claims job.
 * Nothing in the Vercel cron list runs that job. This call is the trigger.
 */
export async function extractStory(actor: ServiceActor, subjectId: string, assetId: string): Promise<StoryCard> {
  assertUuid(assetId);
  const workspaceId = await runRead(actor, async ({ tx }) => {
    const { access } = await gate(tx, actor, subjectId, "enter");
    if (!access.add && !access.review) throw new ServiceError("forbidden", "role_insufficient");
    const asset = await tx
      .selectFrom("assets")
      .select(["id", "uploader_id"])
      .where("id", "=", assetId)
      .where("subject_id", "=", subjectId)
      .executeTakeFirst();
    if (!asset) throw new ServiceError("not_found", "story_not_found");
    if (!access.review && asset.uploader_id !== actor.accountId) throw new ServiceError("not_found", "story_not_found");
    const { workspaceId: ws } = await rolesFor(tx, actor.accountId, subjectId);
    return ws;
  });
  try {
    await runClaimExtraction({ workspaceId, subjectId }, assetId, { router: storiesRouter() });
  } catch (err) {
    if (err instanceof MemoryError && err.message === "extraction_in_progress") return readStoryCard(actor, subjectId, assetId);
    if (err instanceof MemoryError || err instanceof ServiceError) asService(err);
    throw new ServiceError("invalid", "extraction_failed");
  }
  return readStoryCard(actor, subjectId, assetId);
}

export async function readStoryReview(actor: ServiceActor, subjectId: string): Promise<StoryReviewDesk> {
  const review = await listReview(actor, subjectId);
  const ready = review.stories.filter((story) => story.state === "REVIEW_REQUIRED");
  const stories: ReviewFactViewBatch[] = ready.slice(0, STORY_BATCH).map((story) => ({
    assetId: story.assetId,
    title: story.title,
    authorship: story.authorship === "SUBJECT" || story.authorship === "CONTRIBUTOR" ? story.authorship : null,
    authorRelation: story.authorRelation,
    text: story.text,
    facts: mapReviewFacts(story.authorship, story.claims),
  }));
  return { stories, waiting: ready.length };
}

export async function submitStoryReview(
  actor: ServiceActor,
  subjectId: string,
  assetId: string,
  input: StoryReviewRequest,
  opts?: ServiceOpts,
): Promise<StoryReviewResult> {
  assertUuid(assetId);
  const body = StoryReviewRequestSchema.parse(input);
  const workspaceId = await runRead(actor, async ({ tx }) => (await gate(tx, actor, subjectId, "review")).workspaceId);
  const result = await decideStory(actor, { ...body, workspaceId, subjectId, assetId }, opts);
  return StoryReviewResultSchema.parse({
    assetId: result.assetId,
    state: result.state,
    outcome: reviewOutcome(body),
  });
}

export async function hideStoryClaim(
  actor: ServiceActor,
  claimId: string,
  input: { subjectId: string; note?: string },
  opts?: ServiceOpts,
): Promise<{ claimId: string; reviewState: "RESTRICTED" }> {
  assertUuid(claimId);
  assertUuid(input.subjectId);
  const workspaceId = await runRead(actor, async ({ tx }) => (await gate(tx, actor, input.subjectId, "review")).workspaceId);
  const result = await restrictClaim(
    actor,
    {
      workspaceId,
      subjectId: input.subjectId,
      claimId,
      ...(input.note ? { note: input.note } : {}),
    },
    opts,
  );
  return { claimId: result.claimId, reviewState: "RESTRICTED" };
}

async function privateFactCount(actor: ServiceActor, subjectId: string): Promise<number> {
  return runRead(actor, async ({ tx }) => {
    const row = await tx
      .selectFrom("claims")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("subject_id", "=", subjectId)
      .where("review_state", "=", "RESTRICTED")
      .executeTakeFirst();
    return Number(row?.n ?? 0);
  });
}

export async function buildStorySnapshot(actor: ServiceActor, subjectId: string): Promise<StorySnapshotPreview> {
  const loaded = await runRead(actor, async ({ tx }) => {
    const { workspaceId } = await gate(tx, actor, subjectId, "publish");
    const approved = await tx
      .selectFrom("segments")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("subject_id", "=", subjectId)
      .where("review_state", "=", "APPROVED")
      .executeTakeFirst();
    return { workspaceId, approved: Number(approved?.n ?? 0) };
  });
  const privateFacts = await privateFactCount(actor, subjectId);
  if (loaded.approved === 0) {
    return StorySnapshotPreviewSchema.parse({
      snapshotId: null,
      passages: 0,
      facts: 0,
      privateFacts,
      integrityOk: false,
      failures: ["nothing_ready"],
    });
  }
  let built;
  try {
    built = await buildSnapshot({ workspaceId: loaded.workspaceId, subjectId }, subjectId, { embed: storiesEmbed() });
  } catch (err) {
    if (err instanceof MemoryError || err instanceof ServiceError) asService(err);
    throw new ServiceError("invalid", "snapshot_failed");
  }
  const split = await runRead(actor, async ({ tx }) => {
    const rows = await tx
      .selectFrom("retrieval_units")
      .select(["unit_kind"])
      .where("snapshot_id", "=", built.snapshotId)
      .execute();
    return {
      facts: rows.filter((row) => row.unit_kind === "CLAIM").length,
      passages: rows.filter((row) => row.unit_kind !== "CLAIM").length,
    };
  });
  return StorySnapshotPreviewSchema.parse({
    snapshotId: built.snapshotId,
    passages: split.passages,
    facts: split.facts,
    privateFacts,
    integrityOk: built.integrity.ok && split.passages + split.facts > 0,
    failures: built.integrity.ok && split.passages + split.facts === 0 ? ["nothing_ready"] : built.integrity.failures,
  });
}

export async function publishStorySnapshot(
  actor: ServiceActor,
  subjectId: string,
  snapshotId: string,
  opts?: ServiceOpts,
): Promise<{ shared: true }> {
  assertUuid(snapshotId);
  await runRead(actor, async ({ tx }) => {
    await gate(tx, actor, subjectId, "publish");
    const snapshot = await tx.selectFrom("snapshots").select(["subject_id"]).where("id", "=", snapshotId).executeTakeFirst();
    if (!snapshot || snapshot.subject_id !== subjectId) throw new ServiceError("not_found", "snapshot_not_found");
  });
  await publishSnapshot(actor, snapshotId, opts);
  return { shared: true };
}
