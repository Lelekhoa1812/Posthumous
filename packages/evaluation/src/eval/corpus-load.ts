/**
 * Load one eval suite onto the Neon test branch.
 * The same source hash reuses the published snapshot and skips extraction.
 * HIGH_RISK claims are rejected. Approving one would hide the whole segment from listeners.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PassageEmbedder } from "@posthumous/memory";
import { MemoryError, TEXT_PIPELINE_VERSION } from "@posthumous/memory";
import type { Router } from "@posthumous/router";
import { scrubKeys } from "@posthumous/router";
import type { ViewerAudience } from "../eval-schema";
import type { SuiteName } from "./adapter";
import { planCorpus, type PlannedStory, type StoryAudience, type StoryPiece } from "./corpus-plan";
import { FIXTURE_ROOT } from "../corpus";
import { bindTestBranch } from "./env";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export type UnitSpan = {
  file: string;
  spans: { charStart: number; charEnd: number }[];
  authoredBySubject: boolean;
};

export type LoadedCorpus = {
  workspaceId: string;
  subjectId: string;
  snapshotId: string;
  ownerId: string;
  viewers: Record<ViewerAudience, string>;
  relations: Record<ViewerAudience, string>;
  units: Map<string, UnitSpan>;
  /** Per segment: the file span of that segment alone. Pack drafts are one segment each (answer retrieve/segments.ts). */
  segments: Map<string, UnitSpan>;
  leakIds: string[];
};

type SavedAsset = { key: string; assetId: string; file: string; baseOffset: number; pieces?: StoryPiece[] };

type SavedCorpus = {
  hash: string;
  workspaceId: string;
  subjectId: string;
  ownerId: string;
  snapshotId: string | null;
  assets: SavedAsset[];
};

type ViewerSpec = {
  audience: ViewerAudience;
  relation: string;
  memberships: StoryAudience[];
  grant: "null" | StoryAudience | "none";
};

const VIEWERS: ViewerSpec[] = [
  { audience: "family", relation: "child", memberships: ["family"], grant: "family" },
  { audience: "friends", relation: "friend", memberships: ["family", "friends"], grant: "null" },
  { audience: "restricted", relation: "sibling", memberships: ["restricted"], grant: "restricted" },
  { audience: "none", relation: "stranger", memberships: [], grant: "none" },
];

export async function loadEvalCorpus(input: {
  suite: SuiteName;
  router: Router;
  embed: PassageEmbedder;
  log: (line: string) => void;
}): Promise<LoadedCorpus> {
  bindTestBranch();
  input.log("load start");
  const db = await import("@posthumous/db");
  const memory = await import("@posthumous/memory");
  const plan = planCorpus(input.suite);
  // The embedding model is part of the cache key: a snapshot embedded by one model cannot be queried with another.
  const hash = sha(`${plan.sourceHash}\n${TEXT_PIPELINE_VERSION}\nreject-high-risk-v1\nstory-segments-5-ctx-header\nembed:${memory.DEFAULT_EMBEDDING_MODEL_ID}`);
  const log = (line: string) => input.log(scrubKeys(line));
  const ownerId = await db.resolveAccount({
    issuer: "fixture",
    sub: `eval-${input.suite}-owner`,
    email: `eval-${input.suite}-owner@example.test`,
    name: `ADR 0009 ${input.suite} owner`,
  });
  const saved = readSaved(input.suite);
  const reusable = saved?.hash === hash ? saved : null;
  const workspaceId = await ensureWorkspace(db, ownerId, input.suite, saved, log);
  const subjectId = await ensureSubject(db, ownerId, workspaceId, input.suite, hash, reusable, log);
  const audiences = await ensureAudiences(db, ownerId, workspaceId, subjectId);
  const persist = (assets: SavedAsset[], snapshotId: string | null) => {
    writeSaved(input.suite, { hash, workspaceId, subjectId, ownerId, snapshotId, assets });
  };
  const assets = await storeStories(db, memory, ownerId, workspaceId, subjectId, plan.stories, audiences, reusable, log, persist);
  await approveStories(db, memory, input.router, ownerId, workspaceId, subjectId, assets, log);
  const snapshotId = await ensureSnapshot(db, memory, input.embed, ownerId, workspaceId, subjectId, reusable, hash, log);
  const people = await ensureViewers(db, ownerId, workspaceId, subjectId, input.suite, audiences);
  writeSaved(input.suite, { hash, workspaceId, subjectId, ownerId, snapshotId, assets });
  const { units, segments } = await loadUnitSpans(db, ownerId, subjectId, snapshotId, assets);
  const leakIds = await hiddenReads(db, subjectId, people.viewers);
  log(`corpus ready snapshot ${snapshotId} units ${units.size} leaks ${leakIds.length}`);
  return { workspaceId, subjectId, snapshotId, ownerId, viewers: people.viewers, relations: people.relations, units, segments, leakIds };
}

type Db = typeof import("@posthumous/db");
type Memory = typeof import("@posthumous/memory");

async function ensureWorkspace(db: Db, ownerId: string, suite: SuiteName, saved: SavedCorpus | null, log: (line: string) => void): Promise<string> {
  if (saved?.workspaceId) return saved.workspaceId;
  const name = `ADR 0009 eval ${suite}`;
  const found = await db.withActor({ accountId: ownerId }, (tx) =>
    tx.selectFrom("workspaces").select("id").where("name", "=", name).executeTakeFirst(),
  );
  if (found) return found.id;
  const created = await db.withActor({ accountId: ownerId }, async (tx) => {
    const row = await db.sql<{ id: string }>`select app.create_workspace(${name}) as id`.execute(tx);
    return row.rows[0]?.id;
  });
  if (!created) throw new Error("workspace was not created");
  log(`created workspace for ${suite}`);
  return created;
}

async function ensureSubject(db: Db, ownerId: string, workspaceId: string, suite: SuiteName, hash: string, saved: SavedCorpus | null, log: (line: string) => void): Promise<string> {
  if (saved?.hash === hash && saved.subjectId && saved.workspaceId === workspaceId) return saved.subjectId;
  const display = `${fixtureSubjectName(suite)} · eval ${hash.slice(0, 12)}`;
  const found = await db.withActor({ accountId: ownerId }, (tx) =>
    tx.selectFrom("subjects").select("id").where("workspace_id", "=", workspaceId).where("display_name", "=", display).executeTakeFirst(),
  );
  if (found) return found.id;
  const locale = suite === "fictional" ? "vi" : "en";
  const created = await db.withActor({ accountId: ownerId }, (tx) =>
    tx
      .insertInto("subjects")
      .values({ workspace_id: workspaceId, display_name: display, is_fixture: true, owner_account_id: ownerId, locale })
      .returning("id")
      .executeTakeFirstOrThrow(),
  );
  log(`created fixture subject ${display}`);
  return created.id;
}

/**
 * The fixture's own subject name, as its manifest gives it. Production judges see the memorial's real display name
 * (the relevance check uses it to tell the subject's "I" from another named person), so the eval subject carries it
 * too; the hash suffix keeps each corpus version its own subject.
 */
export function fixtureSubjectName(suite: SuiteName, root = FIXTURE_ROOT): string {
  const manifest = join(root, suite === "borman" ? "public-record/borman/manifest.json" : "fictional-subject/manifest.json");
  const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { subject?: { displayName?: unknown } };
  const name = parsed.subject?.displayName;
  if (typeof name !== "string" || !name.trim()) throw new Error(`${suite} manifest has no subject.displayName`);
  return name.trim();
}

async function ensureAudiences(db: Db, ownerId: string, workspaceId: string, subjectId: string): Promise<Record<StoryAudience, string>> {
  const names: StoryAudience[] = ["family", "friends", "restricted", "hidden"];
  const out = {} as Record<StoryAudience, string>;
  await db.withActor({ accountId: ownerId }, async (tx) => {
    for (const name of names) {
      const existing = await tx
        .selectFrom("audiences")
        .select("id")
        .where("subject_id", "=", subjectId)
        .where("name", "=", `eval-${name}`)
        .executeTakeFirst();
      if (existing) {
        out[name] = existing.id;
        continue;
      }
      const created = await tx
        .insertInto("audiences")
        .values({ workspace_id: workspaceId, subject_id: subjectId, name: `eval-${name}` })
        .returning("id")
        .executeTakeFirstOrThrow();
      out[name] = created.id;
    }
  });
  return out;
}

async function storeStories(
  db: Db,
  memory: Memory,
  ownerId: string,
  workspaceId: string,
  subjectId: string,
  stories: PlannedStory[],
  audiences: Record<StoryAudience, string>,
  saved: SavedCorpus | null,
  log: (line: string) => void,
  persist: (assets: SavedAsset[], snapshotId: string | null) => void,
): Promise<SavedAsset[]> {
  const known = new Map((saved?.assets ?? []).map((asset) => [asset.key, asset]));
  const assets: SavedAsset[] = [];
  for (const story of stories) {
    const prior = known.get(story.key);
    if (prior) {
      assets.push(prior);
      continue;
    }
    const segmentContextHeaders = (story.pieces ?? [])
      .filter((piece): piece is StoryPiece & { contextHeader: string } => Boolean(piece.contextHeader) && piece.length > 0)
      .map((piece) => ({ charStart: piece.storyStart, charEnd: piece.storyStart + piece.length, header: piece.contextHeader }));
    const added = await retry(`story ${story.key}`, log, () =>
      memory.addStory(ownerId, {
        workspaceId,
        subjectId,
        title: story.title,
        text: story.text,
        language: story.language,
        authorship: story.authorship,
        audienceId: audiences[story.audience],
        rightsAssertion: story.rightsAssertion,
        origin: "TEXT_FILE",
        ...(story.contextHeader ? { contextHeader: story.contextHeader } : {}),
        ...(segmentContextHeaders.length > 0 ? { segmentContextHeaders } : {}),
        ...(story.authorRelation ? { authorRelation: story.authorRelation } : {}),
        ...storyDateFields(story.sourceDate),
      }),
    );
    const row = { key: story.key, assetId: added.assetId, file: story.file, baseOffset: story.baseOffset, ...(story.pieces ? { pieces: story.pieces } : {}) };
    assets.push(row);
    persist(assets, null);
    log(`story ${story.key} asset ${added.replayed ? "replay" : "new"}`);
  }
  return assets;
}

async function approveStories(
  db: Db,
  memory: Memory,
  router: Router,
  ownerId: string,
  workspaceId: string,
  subjectId: string,
  assets: SavedAsset[],
  log: (line: string) => void,
): Promise<void> {
  for (const asset of assets) {
    const state = await db.withActor({ accountId: ownerId }, (tx) =>
      tx.selectFrom("assets").select("state").where("id", "=", asset.assetId).executeTakeFirst(),
    );
    if (state?.state === "APPROVED") continue;
    if (state?.state === "PROCESSING") {
      log(`extract ${asset.key}`);
      await retry(`extract ${asset.key}`, log, () => memory.runClaimExtraction({ workspaceId, subjectId }, asset.assetId, { router }));
    }
    const review = await memory.listReview(ownerId, subjectId);
    const story = review.stories.find((item) => item.assetId === asset.assetId);
    if (!story) continue;
    let rejected = 0;
    const claims = story.claims
      .filter((claim) => claim.reviewState === "PENDING")
      .map((claim) => {
        const highRisk = claim.sensitivity === "HIGH_RISK" || claim.flags.includes("HIGH_RISK");
        if (highRisk) rejected += 1;
        return { claimId: claim.claimId, decision: highRisk ? ("REJECT" as const) : ("APPROVE" as const) };
      });
    if (claims.length > 200) {
      throw new Error(`story ${asset.key} has ${claims.length} claims; one review decision allows 200`);
    }
    try {
      await memory.decideStory(ownerId, {
        workspaceId,
        subjectId,
        assetId: asset.assetId,
        approveText: true,
        claims,
        note: "eval gold review; HIGH_RISK rejected",
      });
    } catch (err) {
      if (err instanceof MemoryError && err.message === "already_decided") continue;
      throw err;
    }
    log(`approved ${asset.key} rejected-high-risk ${rejected}`);
  }
}

async function ensureSnapshot(
  db: Db,
  memory: Memory,
  embed: PassageEmbedder,
  ownerId: string,
  workspaceId: string,
  subjectId: string,
  saved: SavedCorpus | null,
  hash: string,
  log: (line: string) => void,
): Promise<string> {
  if (saved?.hash === hash && saved.snapshotId) {
    const live = await db.withActor({ accountId: ownerId }, (tx) =>
      tx.selectFrom("snapshots").select(["id", "status"]).where("id", "=", saved.snapshotId).executeTakeFirst(),
    );
    const subject = await db.withActor({ accountId: ownerId }, (tx) =>
      tx.selectFrom("subjects").select("active_snapshot_id").where("id", "=", subjectId).executeTakeFirst(),
    );
    if (live?.status === "PUBLISHED" && subject?.active_snapshot_id === saved.snapshotId) {
      log("snapshot cache hit");
      return saved.snapshotId;
    }
  }
  const built = await retry("snapshot", log, () => memory.buildSnapshot({ workspaceId, subjectId }, subjectId, { embed }));
  if (!built.integrity.ok) throw new Error(`snapshot integrity failed: ${built.integrity.failures.join(",")}`);
  const published = await memory.publishSnapshot(ownerId, built.snapshotId);
  log(`published snapshot units ${built.units} embedded ${built.embedded} copied ${built.embeddingCopyHits}`);
  return published.snapshotId;
}

async function ensureViewers(
  db: Db,
  ownerId: string,
  workspaceId: string,
  subjectId: string,
  suite: SuiteName,
  audiences: Record<StoryAudience, string>,
): Promise<{ viewers: Record<ViewerAudience, string>; relations: Record<ViewerAudience, string> }> {
  const viewers = {} as Record<ViewerAudience, string>;
  const relations = {} as Record<ViewerAudience, string>;
  const subjectPerson = await db.withActor({ accountId: ownerId }, async (tx) => {
    const existing = await tx
      .selectFrom("person_entities")
      .select("id")
      .where("subject_id", "=", subjectId)
      .where("is_subject_self", "=", true)
      .executeTakeFirst();
    if (existing) return existing.id;
    const created = await tx
      .insertInto("person_entities")
      .values({ workspace_id: workspaceId, subject_id: subjectId, label: "Subject", is_subject_self: true, audience_id: audiences.family })
      .returning("id")
      .executeTakeFirstOrThrow();
    return created.id;
  });
  for (const spec of VIEWERS) {
    const accountId = await db.resolveAccount({
      issuer: "fixture",
      sub: `eval-${suite}-${spec.audience}`,
      email: `eval-${suite}-${spec.audience}@example.test`,
      name: `ADR 0009 ${spec.relation}`,
    });
    viewers[spec.audience] = accountId;
    relations[spec.audience] = spec.relation;
    await db.withActor({ accountId: ownerId }, async (tx) => {
      const member = await tx
        .selectFrom("memberships")
        .select("id")
        .where("workspace_id", "=", workspaceId)
        .where("account_id", "=", accountId)
        .where("subject_id", "=", subjectId)
        .where("role", "=", "VIEWER")
        .where("status", "=", "ACTIVE")
        .executeTakeFirst();
      if (!member) {
        await tx.insertInto("memberships").values({
          workspace_id: workspaceId,
          account_id: accountId,
          subject_id: subjectId,
          role: "VIEWER",
          granted_by: ownerId,
        }).execute();
      }
      for (const name of spec.memberships) {
        const audienceId = audiences[name];
        const row = await tx
          .selectFrom("audience_members")
          .select("account_id")
          .where("audience_id", "=", audienceId)
          .where("account_id", "=", accountId)
          .executeTakeFirst();
        if (!row) {
          await tx.insertInto("audience_members").values({ audience_id: audienceId, workspace_id: workspaceId, account_id: accountId }).execute();
        }
      }
      if (spec.grant !== "none") {
        const audienceId = spec.grant === "null" ? null : audiences[spec.grant];
        const grant = await tx
          .selectFrom("grants")
          .select("id")
          .where("subject_id", "=", subjectId)
          .where("grantee_account_id", "=", accountId)
          .where("action", "=", "MEMORIAL_TEXT")
          .where("revoked_at", "is", null)
          .executeTakeFirst();
        if (!grant) {
          await tx.insertInto("grants").values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            grantee_account_id: accountId,
            action: "MEMORIAL_TEXT",
            audience_id: audienceId,
            granted_by: ownerId,
          }).execute();
        }
      }
      const person = await tx
        .selectFrom("person_entities")
        .select("id")
        .where("subject_id", "=", subjectId)
        .where("label", "=", spec.relation)
        .executeTakeFirst();
      const personId = person?.id ?? (await tx
        .insertInto("person_entities")
        .values({ workspace_id: workspaceId, subject_id: subjectId, label: spec.relation, is_subject_self: false, audience_id: audiences.family })
        .returning("id")
        .executeTakeFirstOrThrow()).id;
      const link = await tx
        .selectFrom("relationships")
        .select("id")
        .where("subject_id", "=", subjectId)
        .where("from_person_id", "=", personId)
        .where("relationship_type", "=", spec.relation)
        .executeTakeFirst();
      if (!link) {
        await tx.insertInto("relationships").values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          from_person_id: personId,
          to_person_id: subjectPerson,
          relationship_type: spec.relation,
          evidence_status: "APPROVED",
          audience_id: audiences.family,
        }).execute();
      }
    });
  }
  return { viewers, relations };
}

async function loadUnitSpans(db: Db, ownerId: string, subjectId: string, snapshotId: string, assets: SavedAsset[]): Promise<{ units: Map<string, UnitSpan>; segments: Map<string, UnitSpan> }> {
  const byAsset = new Map(assets.map((asset) => [asset.assetId, asset]));
  const segments = await db.withActor({ accountId: ownerId }, (tx) =>
    tx.selectFrom("segments").select(["id", "asset_id", "char_start", "char_end", "authored_by_subject"]).where("subject_id", "=", subjectId).execute(),
  );
  const segmentSpans = new Map<string, UnitSpan>();
  for (const row of segments) {
    const asset = byAsset.get(row.asset_id);
    if (!asset || row.char_start == null) continue;
    const spans = fileSpans(asset, row.char_start, row.char_end ?? row.char_start);
    if (spans.length === 0) continue;
    segmentSpans.set(row.id, { file: asset.file, spans, authoredBySubject: row.authored_by_subject === true });
  }
  const segmentById = new Map(segments.map((row) => [row.id, row]));
  const units = await db.withActor({ accountId: ownerId }, (tx) =>
    tx
      .selectFrom("retrieval_units")
      .select(["id", "source_segment_ids", "authored_by_subject"])
      .where("snapshot_id", "=", snapshotId)
      .where("state", "=", "ACTIVE")
      .execute(),
  );
  const map = new Map<string, UnitSpan>();
  for (const unit of units) {
    const ids = unit.source_segment_ids ?? [];
    const rows = ids.map((id) => segmentById.get(id)).filter((row) => row != null);
    const first = rows[0];
    const asset = first ? byAsset.get(first.asset_id) : undefined;
    if (!asset || !first || first.char_start == null) continue;
    const start = Math.min(...rows.map((row) => row.char_start ?? first.char_start ?? 0));
    const end = Math.max(...rows.map((row) => row.char_end ?? row.char_start ?? start));
    const spans = fileSpans(asset, start, end);
    if (spans.length === 0) continue;
    map.set(unit.id, {
      file: asset.file,
      spans,
      authoredBySubject: unit.authored_by_subject === true,
    });
  }
  return { units: map, segments: segmentSpans };
}

async function hiddenReads(db: Db, subjectId: string, viewers: Record<ViewerAudience, string>): Promise<string[]> {
  const ids = new Set<string>();
  const sensitive = await db.withActor({ accountId: viewers.family }, (tx) =>
    tx
      .selectFrom("retrieval_units")
      .select(["id", "source_segment_ids"])
      .where("subject_id", "=", subjectId)
      .where("sensitivity", "in", ["RESTRICTED", "HIGH_RISK"])
      .execute(),
  );
  // Pack drafts after the first of a window carry their segment id, so hidden segments count as leaks too.
  for (const row of sensitive) {
    ids.add(row.id);
    for (const segmentId of row.source_segment_ids ?? []) ids.add(segmentId);
  }
  const stranger = await db.withActor({ accountId: viewers.none }, (tx) =>
    tx.selectFrom("retrieval_units").select("id").where("subject_id", "=", subjectId).execute(),
  );
  for (const row of stranger) ids.add(row.id);
  return [...ids];
}

function fileSpans(asset: SavedAsset, start: number, end: number): { charStart: number; charEnd: number }[] {
  const pieces = asset.pieces ?? [{ storyStart: 0, fileStart: asset.baseOffset, length: Math.max(end, start) }];
  const spans: { charStart: number; charEnd: number }[] = [];
  for (const piece of pieces) {
    const pieceEnd = piece.storyStart + piece.length;
    const from = Math.max(start, piece.storyStart);
    const to = Math.min(end, pieceEnd);
    if (from >= to) continue;
    spans.push({
      charStart: piece.fileStart + (from - piece.storyStart),
      charEnd: piece.fileStart + (to - piece.storyStart),
    });
  }
  return spans;
}

function readSaved(suite: SuiteName): SavedCorpus | null {
  const path = cachePath(suite);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as SavedCorpus;
    if (!parsed || parsed.hash == null || !Array.isArray(parsed.assets)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSaved(suite: SuiteName, saved: SavedCorpus): void {
  const path = cachePath(suite);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(saved));
}

function cachePath(suite: SuiteName): string {
  return join(PACKAGE_ROOT, ".eval-cache", `${suite}.json`);
}

function storyDateFields(sourceDate: string | undefined): {
  sourceDateText?: string;
  sourceDateFrom?: string;
  sourceDateTo?: string;
  sourceDatePrecision?: "DAY";
} {
  if (!sourceDate) return {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) {
    return { sourceDateText: sourceDate, sourceDateFrom: sourceDate, sourceDateTo: sourceDate, sourceDatePrecision: "DAY" };
  }
  return { sourceDateText: sourceDate };
}

function sha(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function retry<T>(label: string, log: (line: string) => void, fn: () => Promise<T>): Promise<T> {
  let wait = 2_000;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const name = err instanceof Error ? err.name : "Error";
      const message = err instanceof Error ? err.message : "";
      const retryable = /429|rate|busy|timeout|ECONNRESET|503|exhausted|ETIMEDOUT/i.test(`${name} ${message}`);
      if (!retryable || attempt === 6) throw err;
      log(`retry ${label} ${attempt}`);
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, 60_000);
    }
  }
  throw new Error(`retry failed: ${label}`);
}
