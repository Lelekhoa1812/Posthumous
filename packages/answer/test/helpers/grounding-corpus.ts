/**
 * Load the fictional fixture onto the Neon test branch.
 * This helper does not import the uncommitted eval corpus loader.
 * `withOwner` is not used. Story writes run as the fixture owner via `withActor`.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Router } from "@posthumous/router";
import type { PassageEmbedder } from "@posthumous/memory";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../../evaluation/fixtures");
const TEXT_EXT = new Set([".md", ".txt", ".json", ".eml"]);
const LOADER_VERSION = "grounding-loader-v1";

export type GroundingCorpus = {
  workspaceId: string;
  subjectId: string;
  snapshotId: string;
  ownerId: string;
  viewers: Record<"family" | "friends" | "restricted" | "none", string>;
  relations: Record<"family" | "friends" | "restricted" | "none", string>;
};

type AudienceName = "family" | "friends" | "restricted" | "hidden";
type ViewerName = "family" | "friends" | "restricted" | "none";

type Planned = {
  key: string;
  text: string;
  language: "en" | "vi" | "mixed";
  authorship: "SUBJECT" | "CONTRIBUTOR";
  audience: AudienceName;
  title: string;
  sourceDate?: string;
  authorRelation?: string;
  origin: "TEXT_FILE" | "GUIDED_CAPTURE";
};

type ManifestFile = {
  path: string;
  languages?: string[];
  sourceDate?: string | null;
  rightsAssertion?: string;
  audience?: string;
  attribution?: string;
};

type Saved = {
  hash: string;
  workspaceId: string;
  subjectId: string;
  ownerId: string;
  snapshotId: string | null;
  viewers?: GroundingCorpus["viewers"];
};

const VIEWERS: Array<{ audience: ViewerName; relation: string; memberships: AudienceName[]; grant: "null" | AudienceName | "none" }> = [
  { audience: "family", relation: "child", memberships: ["family"], grant: "family" },
  { audience: "friends", relation: "friend", memberships: ["family", "friends"], grant: "null" },
  { audience: "restricted", relation: "sibling", memberships: ["restricted"], grant: "restricted" },
  { audience: "none", relation: "stranger", memberships: [], grant: "none" },
];

function hashStories(stories: Planned[]): string {
  const body = stories.map((story) => `${story.key}\n${story.authorship}\n${story.audience}\n${story.text}`).join("\n---\n");
  return createHash("sha256").update(`${LOADER_VERSION}\n${body}`).digest("hex");
}

function audienceOf(value: string | undefined): AudienceName {
  if (value === "friends" || value === "restricted" || value === "hidden") return value;
  return "family";
}

function languageOf(languages: string[] | undefined, text: string): "en" | "vi" | "mixed" {
  const marks = /[ăâêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵđ]/i.test(text);
  if (languages?.includes("en") && languages.includes("vi")) return "mixed";
  if (languages?.includes("vi") || marks) return languages?.includes("en") ? "mixed" : "vi";
  return "en";
}

function dateFields(sourceDate: string | undefined): {
  sourceDatePrecision: "UNKNOWN" | "YEAR" | "MONTH" | "DAY";
  sourceDateFrom?: string;
  sourceDateTo?: string;
  sourceDateText?: string;
} {
  if (!sourceDate) return { sourceDatePrecision: "UNKNOWN" };
  if (/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) {
    return { sourceDatePrecision: "DAY", sourceDateFrom: sourceDate, sourceDateTo: sourceDate, sourceDateText: sourceDate };
  }
  const month = /^(\d{4})-(\d{2})$/.exec(sourceDate);
  if (month) {
    const year = Number(month[1]);
    const mon = Number(month[2]);
    const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    const pad = (n: number) => String(n).padStart(2, "0");
    const from = `${year}-${pad(mon)}-01`;
    const to = `${year}-${pad(mon)}-${pad(last)}`;
    return { sourceDatePrecision: "MONTH", sourceDateFrom: from, sourceDateTo: to, sourceDateText: sourceDate };
  }
  if (/^\d{4}$/.test(sourceDate)) {
    return { sourceDatePrecision: "YEAR", sourceDateFrom: `${sourceDate}-01-01`, sourceDateTo: `${sourceDate}-12-31`, sourceDateText: sourceDate };
  }
  return { sourceDatePrecision: "UNKNOWN", sourceDateText: sourceDate };
}

function relationFor(speaker: string): string {
  if (speaker.includes("Minh Đức") || speaker.includes("Minh Duc")) return "nephew";
  if (speaker.includes("Thu Hà") || speaker.includes("Thu Ha")) return "daughter";
  if (speaker.includes("Minh Khang")) return "son";
  if (speaker.includes("Helen")) return "friend";
  return "contributor";
}

function pushCapture(stories: Planned[], file: string, text: string, audience: AudienceName, rights: string): boolean {
  let parsed: { items?: Array<{ response?: unknown; language?: string; audience?: string }> };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    return false;
  }
  if (!Array.isArray(parsed.items)) return false;
  parsed.items.forEach((item, index) => {
    if (typeof item.response !== "string" || item.response.trim().length === 0) return;
    stories.push({
      key: `${file}#${index}`,
      text: item.response,
      language: item.language === "vi" ? "vi" : languageOf(undefined, item.response),
      authorship: "SUBJECT",
      audience: audienceOf(item.audience ?? audience),
      title: file,
      origin: "GUIDED_CAPTURE",
      rightsAssertion: rights,
    } as Planned & { rightsAssertion: string });
  });
  return stories.some((story) => story.key.startsWith(`${file}#`));
}

type PlannedWithRights = Planned & { rights: string };

function planStories(): PlannedWithRights[] {
  const manifest = JSON.parse(readFileSync(join(FIXTURES, "fictional-subject/manifest.json"), "utf8")) as { files?: ManifestFile[] };
  const stories: PlannedWithRights[] = [];
  for (const file of manifest.files ?? []) {
    if (file.path === "README.md") continue;
    const ext = file.path.slice(file.path.lastIndexOf("."));
    if (!TEXT_EXT.has(ext)) continue;
    const rel = `fictional-subject/${file.path}`;
    const text = readFileSync(join(FIXTURES, rel), "utf8").replace(/\r\n/g, "\n");
    const audience = audienceOf(file.audience);
    const rights = file.rightsAssertion ?? "fictional-fixture-no-real-person";
    const date = file.sourceDate ?? undefined;
    if (file.path.endsWith(".json") && file.path.includes("capture")) {
      const before = stories.length;
      const capture: Planned[] = [];
      if (pushCapture(capture, rel, text, audience, rights)) {
        for (const story of capture) stories.push({ ...story, rights, ...(date ? { sourceDate: date } : {}) });
        if (stories.length > before) continue;
      }
    }
    if (file.path.endsWith("family-whatsapp.txt")) {
      const buckets = new Map<string, string[]>();
      for (const line of text.split("\n")) {
        const match = /^\[(\d{2})\/(\d{2})\/(\d{4}), [^\]]+\] ([^:]+): (.+)$/.exec(line);
        if (!match) continue;
        const speaker = match[4]!.trim();
        const list = buckets.get(speaker) ?? [];
        list.push(line);
        buckets.set(speaker, list);
      }
      for (const [speaker, lines] of buckets) {
        const subject = speaker === "Mai Linh Tran";
        stories.push({
          key: `${rel}#${speaker}`,
          text: lines.join("\n"),
          language: "mixed",
          authorship: subject ? "SUBJECT" : "CONTRIBUTOR",
          audience,
          title: subject ? file.path : speaker,
          sourceDate: "2022-03-15",
          origin: "TEXT_FILE",
          rights,
          ...(subject ? {} : { authorRelation: relationFor(speaker) }),
        });
      }
      continue;
    }
    if (file.path.endsWith("helen-forward.eml")) {
      const marker = text.indexOf("Forwarded message");
      const head = marker > 0 ? text.slice(0, marker) : text;
      const tail = marker > 0 ? text.slice(marker) : "";
      stories.push({
        key: `${rel}#own`,
        text: head,
        language: "en",
        authorship: "SUBJECT",
        audience,
        title: file.path,
        sourceDate: "2011-04-02",
        origin: "TEXT_FILE",
        rights,
      });
      if (tail.trim()) {
        stories.push({
          key: `${rel}#helen`,
          text: tail,
          language: "en",
          authorship: "CONTRIBUTOR",
          audience,
          title: "Helen Carter",
          sourceDate: "2011-04-01",
          authorRelation: "friend",
          origin: "TEXT_FILE",
          rights,
        });
      }
      continue;
    }
    const third = file.attribution === "THIRD_PARTY" || file.attribution === "MIXED";
    const clinic = file.path.includes("medical-note");
    stories.push({
      key: rel,
      text,
      language: languageOf(file.languages, text),
      authorship: third || clinic ? "CONTRIBUTOR" : "SUBJECT",
      audience,
      title: clinic ? "Clinic note" : file.path.includes("cousin") ? "Trần Văn Quang" : file.path,
      origin: "TEXT_FILE",
      rights,
      ...(date ? { sourceDate: date } : {}),
      ...(file.path.includes("cousin") ? { authorRelation: "cousin" } : {}),
      ...(clinic ? { authorRelation: "clinic" } : {}),
    });
  }
  return stories;
}

function readSaved(path: string): Saved | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Saved;
  } catch {
    return null;
  }
}

function writeSaved(path: string, saved: Saved): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(saved)}\n`);
}

async function retry<T>(label: string, log: (line: string) => void, fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      const code = err instanceof Error ? err.message : "failed";
      log(`retry ${label} ${attempt} ${code.slice(0, 80)}`);
    }
  }
  throw last;
}

export async function loadGroundingCorpus(input: {
  router: Router;
  embed: PassageEmbedder;
  cachePath: string;
  log: (line: string) => void;
}): Promise<GroundingCorpus> {
  const db = await import("@posthumous/db");
  const memory = await import("@posthumous/memory");
  const stories = planStories();
  const hash = hashStories(stories);
  const saved = readSaved(input.cachePath);
  const ownerId = await db.resolveAccount({
    issuer: "fixture",
    sub: "grounding-fictional-owner",
    email: "grounding-fictional-owner@example.test",
    name: "Grounding fixture owner",
  });
  const workspaceId = await ensureWorkspace(db, ownerId, saved);
  const subjectId = await ensureSubject(db, ownerId, workspaceId, hash, saved, input.log);
  if (saved?.hash === hash && saved.snapshotId && saved.subjectId === subjectId && saved.viewers) {
    const live = await db.withActor({ accountId: ownerId }, async (tx) => {
      const snapshot = await tx.selectFrom("snapshots").select(["id", "status"]).where("id", "=", saved.snapshotId).executeTakeFirst();
      const subject = await tx.selectFrom("subjects").select("active_snapshot_id").where("id", "=", subjectId).executeTakeFirst();
      return snapshot?.status === "PUBLISHED" && subject?.active_snapshot_id === saved.snapshotId;
    });
    if (live) {
      input.log("corpus cache hit");
      return {
        workspaceId,
        subjectId,
        snapshotId: saved.snapshotId,
        ownerId,
        viewers: saved.viewers,
        relations: Object.fromEntries(VIEWERS.map((spec) => [spec.audience, spec.relation])) as GroundingCorpus["relations"],
      };
    }
  }
  const audiences = await ensureAudiences(db, ownerId, workspaceId, subjectId);
  input.log(`stories ${stories.length}`);
  const assetIds: string[] = [];
  for (const story of stories) {
    const added = await retry(story.key, input.log, () =>
      memory.addStory(ownerId, {
        workspaceId,
        subjectId,
        title: story.title.slice(0, 200),
        text: story.text,
        language: story.language,
        authorship: story.authorship,
        audienceId: audiences[story.audience],
        rightsAssertion: story.rights,
        origin: story.origin,
        ...(story.authorRelation ? { authorRelation: story.authorRelation } : {}),
        ...dateFields(story.sourceDate),
      }),
    );
    assetIds.push(added.assetId);
  }
  await approveAll(db, memory, input.router, ownerId, workspaceId, subjectId, assetIds, input.log);
  const built = await retry("snapshot", input.log, () => memory.buildSnapshot({ workspaceId, subjectId }, subjectId, { embed: input.embed }));
  if (!built.integrity.ok) throw new Error(`snapshot integrity failed: ${built.integrity.failures.join(",")}`);
  const published = await memory.publishSnapshot(ownerId, built.snapshotId);
  input.log(`published units ${built.units}`);
  const people = await ensureViewers(db, ownerId, workspaceId, subjectId, audiences);
  writeSaved(input.cachePath, { hash, workspaceId, subjectId, ownerId, snapshotId: published.snapshotId, viewers: people.viewers });
  return { workspaceId, subjectId, snapshotId: published.snapshotId, ownerId, ...people };
}

type Db = typeof import("@posthumous/db");
type Memory = typeof import("@posthumous/memory");

async function ensureWorkspace(db: Db, ownerId: string, saved: Saved | null): Promise<string> {
  if (saved?.workspaceId) return saved.workspaceId;
  const name = "Grounding harness fictional";
  const found = await db.withActor({ accountId: ownerId }, (tx) =>
    tx.selectFrom("workspaces").select("id").where("name", "=", name).executeTakeFirst(),
  );
  if (found) return found.id;
  const created = await db.withActor({ accountId: ownerId }, async (tx) => {
    const row = await db.sql<{ id: string }>`select app.create_workspace(${name}) as id`.execute(tx);
    return row.rows[0]?.id;
  });
  if (!created) throw new Error("workspace was not created");
  return created;
}

async function ensureSubject(db: Db, ownerId: string, workspaceId: string, hash: string, saved: Saved | null, log: (line: string) => void): Promise<string> {
  if (saved?.hash === hash && saved.subjectId) return saved.subjectId;
  const display = `Grounding fixture ${hash.slice(0, 12)}`;
  const found = await db.withActor({ accountId: ownerId }, (tx) =>
    tx.selectFrom("subjects").select("id").where("workspace_id", "=", workspaceId).where("display_name", "=", display).executeTakeFirst(),
  );
  if (found) return found.id;
  const created = await db.withActor({ accountId: ownerId }, (tx) =>
    tx
      .insertInto("subjects")
      .values({ workspace_id: workspaceId, display_name: display, is_fixture: true, owner_account_id: ownerId, locale: "vi" })
      .returning("id")
      .executeTakeFirstOrThrow(),
  );
  log("created fixture subject");
  return created.id;
}

async function ensureAudiences(db: Db, ownerId: string, workspaceId: string, subjectId: string): Promise<Record<AudienceName, string>> {
  const names: AudienceName[] = ["family", "friends", "restricted", "hidden"];
  const out = {} as Record<AudienceName, string>;
  await db.withActor({ accountId: ownerId }, async (tx) => {
    for (const name of names) {
      const existing = await tx
        .selectFrom("audiences")
        .select("id")
        .where("subject_id", "=", subjectId)
        .where("name", "=", `grounding-${name}`)
        .executeTakeFirst();
      if (existing) {
        out[name] = existing.id;
        continue;
      }
      const created = await tx
        .insertInto("audiences")
        .values({ workspace_id: workspaceId, subject_id: subjectId, name: `grounding-${name}` })
        .returning("id")
        .executeTakeFirstOrThrow();
      out[name] = created.id;
    }
  });
  return out;
}

async function approveAll(
  db: Db,
  memory: Memory,
  router: Router,
  ownerId: string,
  workspaceId: string,
  subjectId: string,
  assetIds: string[],
  log: (line: string) => void,
): Promise<void> {
  for (const [index, assetId] of assetIds.entries()) {
    const state = await db.withActor({ accountId: ownerId }, (tx) =>
      tx.selectFrom("assets").select("state").where("id", "=", assetId).executeTakeFirst(),
    );
    if (state?.state === "APPROVED") continue;
    if (state?.state === "PROCESSING") {
      log(`extract ${index + 1}/${assetIds.length}`);
      await retry(`extract ${index + 1}`, log, () => memory.runClaimExtraction({ workspaceId, subjectId }, assetId, { router }));
    }
    const review = await memory.listReview(ownerId, subjectId);
    const story = review.stories.find((item) => item.assetId === assetId);
    if (!story) continue;
    const claims = story.claims
      .filter((claim) => claim.reviewState === "PENDING")
      .map((claim) => {
        const highRisk = claim.sensitivity === "HIGH_RISK" || claim.flags.includes("HIGH_RISK");
        return { claimId: claim.claimId, decision: highRisk ? ("REJECT" as const) : ("APPROVE" as const) };
      });
    try {
      await memory.decideStory(ownerId, {
        workspaceId,
        subjectId,
        assetId,
        approveText: true,
        claims,
        note: "grounding harness; HIGH_RISK rejected",
      });
    } catch (err) {
      if (err instanceof memory.MemoryError && err.message === "already_decided") continue;
      throw err;
    }
  }
}

async function ensureViewers(
  db: Db,
  ownerId: string,
  workspaceId: string,
  subjectId: string,
  audiences: Record<AudienceName, string>,
): Promise<{ viewers: GroundingCorpus["viewers"]; relations: GroundingCorpus["relations"] }> {
  const viewers = {} as GroundingCorpus["viewers"];
  const relations = {} as GroundingCorpus["relations"];
  for (const spec of VIEWERS) {
    const accountId = await db.resolveAccount({
      issuer: "fixture",
      sub: `grounding-fictional-${spec.audience}`,
      email: `grounding-fictional-${spec.audience}@example.test`,
      name: `Grounding ${spec.relation}`,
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
    });
  }
  return { viewers, relations };
}
