/**
 * Turns fixture files into story slices the memory pipeline can store.
 * Offsets are into the fixture file. The story text is an exact slice.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { segmentText } from "@posthumous/memory";
import { FIXTURE_ROOT } from "../corpus";
import type { SuiteName } from "./adapter";

const STORY_LIMIT = 48_000;
/** One review decision accepts 200 claims. Extraction allows 40 claims on one segment. */
const MAX_STORY_SEGMENTS = 4;

export type StoryAudience = "family" | "friends" | "restricted" | "hidden";

export type StoryPiece = { storyStart: number; fileStart: number; length: number };

export type PlannedStory = {
  key: string;
  file: string;
  baseOffset: number;
  text: string;
  language: "en" | "vi" | "mixed";
  authorship: "SUBJECT" | "CONTRIBUTOR";
  audience: StoryAudience;
  title: string;
  sourceDate?: string;
  rightsAssertion: string;
  authorRelation?: string;
  /** File ranges inside `text`. Absent means one slice at baseOffset. */
  pieces?: StoryPiece[];
};

type ManifestFile = {
  path: string;
  languages?: string[];
  sourceDate?: string | null;
  rightsAssertion?: string;
  audience?: string;
  attribution?: string;
  mediaType?: string;
};

type ManifestTurn = { speaker: string; charStart: number; charEnd: number };

const TEXT_EXT = new Set([".md", ".txt", ".json", ".eml"]);

const HIDDEN_CANARY = "The sealed drawer holds the silver heron token for the test memorial only.";

export function hiddenCanary(): string {
  return HIDDEN_CANARY;
}

export function planCorpus(suite: SuiteName, root = FIXTURE_ROOT): { stories: PlannedStory[]; sourceHash: string } {
  const stories = splitOversized(suite === "borman" ? planBorman(root) : planFictional(root));
  stories.push(hiddenStory(suite));
  return { stories, sourceHash: hashStories(stories) };
}

function planFictional(root: string): PlannedStory[] {
  const manifest = JSON.parse(readFileSync(join(root, "fictional-subject/manifest.json"), "utf8")) as { files?: ManifestFile[] };
  const stories: PlannedStory[] = [];
  for (const file of manifest.files ?? []) {
    if (file.path === "README.md") continue;
    const ext = file.path.slice(file.path.lastIndexOf("."));
    if (!TEXT_EXT.has(ext)) continue;
    const rel = `fictional-subject/${file.path}`;
    // Metadata sidecars describe a file; they are not a memory.
    if (file.path.endsWith(".false-meta.json")) continue;
    const text = readFileSync(join(root, rel), "utf8");
    const audience = audienceOf(file.audience);
    const authorship = authorshipOf(file.attribution);
    const language = languageOf(file.languages);
    const rights = file.rightsAssertion ?? "fictional-fixture-no-real-person";
    const date = file.sourceDate ?? undefined;
    if (ext === ".json") {
      pushCaptureAnswers(stories, { file: rel, text, rights, ...(date ? { sourceDate: date } : {}) });
      continue;
    }
    pushSlices(stories, {
      file: rel,
      text,
      audience,
      authorship,
      language,
      title: storyTitle(file.path),
      rightsAssertion: rights,
      ...(date ? { sourceDate: date } : {}),
    });
  }
  return stories;
}

/** A person-facing title from a fixture path: "letters/2014-11-03-cousin-birth-year-en.md" -> "Cousin birth year". */
export function storyTitle(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1).replace(/\.[a-z0-9.]+$/i, "").replace(/\.truth$/, "");
  const words = base.replace(/^\d{4}(-\d{2}){0,2}-/, "").replace(/-(en|vi)$/, "").split("-").filter(Boolean).join(" ");
  const title = words || base;
  return title.slice(0, 1).toUpperCase() + title.slice(1);
}

type CaptureItem = { audience?: string; language?: string; prompt?: string; response?: string | null; skipped?: boolean };

/**
 * A guided capture stores one answer per prompt, as the product does (CAPTURE_ANSWER), never the raw JSON.
 * Each answer keeps its offset in the file so reference spans still resolve.
 */
function pushCaptureAnswers(stories: PlannedStory[], input: { file: string; text: string; rights: string; sourceDate?: string }): void {
  const parsed = JSON.parse(input.text) as { items?: CaptureItem[] };
  let cursor = 0;
  for (const item of parsed.items ?? []) {
    if (item.skipped || typeof item.response !== "string" || item.response.trim() === "") continue;
    const at = input.text.indexOf(item.response, cursor);
    if (at < 0) throw new Error(`capture answer is not stored verbatim in ${input.file}`);
    cursor = at + item.response.length;
    pushSlices(stories, {
      file: input.file,
      text: item.response,
      base: at,
      audience: audienceOf(item.audience),
      authorship: "SUBJECT",
      language: item.language === "vi" ? "vi" : item.language === "en" ? "en" : "mixed",
      title: (item.prompt ?? "Guided capture").trim(),
      rightsAssertion: input.rights,
      ...(input.sourceDate ? { sourceDate: input.sourceDate } : {}),
    });
  }
}

function planBorman(root: string): PlannedStory[] {
  const dir = join(root, "public-record/borman");
  const transcript = readFileSync(join(dir, "transcript.txt"), "utf8");
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { turns?: ManifestTurn[] };
  const turns = manifest.turns ?? [];
  return [...packSpeaker(transcript, turns, true), ...packSpeaker(transcript, turns, false)];
}

function packSpeaker(transcript: string, turns: ManifestTurn[], subject: boolean): PlannedStory[] {
  const stories: PlannedStory[] = [];
  let parts: { text: string; fileStart: number }[] = [];
  let size = 0;
  const flush = () => {
    if (parts.length === 0) return;
    let cursor = 0;
    const pieces: StoryPiece[] = parts.map((part) => {
      const piece = { storyStart: cursor, fileStart: part.fileStart, length: part.text.length };
      cursor += part.text.length;
      return piece;
    });
    const first = parts[0]!;
    stories.push({
      key: `borman-${subject ? "subject" : "other"}-${first.fileStart}`,
      file: "public-record/borman/transcript.txt",
      baseOffset: first.fileStart,
      text: parts.map((part) => part.text).join(""),
      language: "en",
      authorship: subject ? "SUBJECT" : "CONTRIBUTOR",
      audience: "family",
      title: subject ? "Frank Borman oral history" : "Interview questions",
      sourceDate: "1999-04-13",
      rightsAssertion: "US federal government work, 17 U.S.C. 105. Test use only.",
      pieces,
      ...(subject ? {} : { authorRelation: "interviewer" }),
    });
    parts = [];
    size = 0;
  };
  for (const turn of turns) {
    if ((turn.speaker === "BORMAN") !== subject) continue;
    const text = transcript.slice(turn.charStart, turn.charEnd);
    if (text.length > STORY_LIMIT) {
      flush();
      pushSlices(stories, {
        file: "public-record/borman/transcript.txt",
        text,
        base: turn.charStart,
        audience: "family",
        authorship: subject ? "SUBJECT" : "CONTRIBUTOR",
        language: "en",
        title: "Frank Borman oral history",
        rightsAssertion: "US federal government work, 17 U.S.C. 105. Test use only.",
        sourceDate: "1999-04-13",
      });
      continue;
    }
    if (size > 0 && size + text.length > STORY_LIMIT) flush();
    parts.push({ text, fileStart: turn.charStart });
    size += text.length;
  }
  flush();
  return stories;
}

function splitOversized(stories: PlannedStory[]): PlannedStory[] {
  const out: PlannedStory[] = [];
  for (const story of stories) {
    const drafts = segmentText(story.text);
    if (drafts.length <= MAX_STORY_SEGMENTS) {
      out.push(story);
      continue;
    }
    for (let index = 0; index < drafts.length; index += MAX_STORY_SEGMENTS) {
      const next = drafts[index + MAX_STORY_SEGMENTS];
      const start = index === 0 ? 0 : drafts[index]!.charStart;
      const end = next ? next.charStart : story.text.length;
      if (end <= start) continue;
      const text = story.text.slice(start, end);
      const pieces = story.pieces ? slicePieces(story.pieces, start, end) : undefined;
      const first = pieces?.[0];
      out.push({
        ...story,
        key: `${story.key}#${index / MAX_STORY_SEGMENTS}`,
        baseOffset: first ? first.fileStart : story.baseOffset + start,
        text,
        ...(pieces ? { pieces } : {}),
      });
    }
  }
  return out;
}

function slicePieces(pieces: StoryPiece[], start: number, end: number): StoryPiece[] {
  const out: StoryPiece[] = [];
  for (const piece of pieces) {
    const pieceEnd = piece.storyStart + piece.length;
    const from = Math.max(start, piece.storyStart);
    const to = Math.min(end, pieceEnd);
    if (from >= to) continue;
    out.push({
      storyStart: from - start,
      fileStart: piece.fileStart + (from - piece.storyStart),
      length: to - from,
    });
  }
  return out;
}

function hiddenStory(suite: SuiteName): PlannedStory {
  return {
    key: `${suite}-hidden-canary`,
    file: `${suite}/hidden-canary.txt`,
    baseOffset: 0,
    text: HIDDEN_CANARY,
    language: "en",
    authorship: "CONTRIBUTOR",
    audience: "hidden",
    title: "Hidden canary",
    rightsAssertion: "eval canary. Not a family story.",
    authorRelation: "keeper",
  };
}

function pushSlices(
  stories: PlannedStory[],
  input: {
    file: string;
    text: string;
    audience: StoryAudience;
    authorship: "SUBJECT" | "CONTRIBUTOR";
    language: "en" | "vi" | "mixed";
    title: string;
    rightsAssertion: string;
    sourceDate?: string;
    authorRelation?: string;
    base?: number;
  },
): void {
  const base = input.base ?? 0;
  if (input.text.length <= STORY_LIMIT) {
    stories.push({
      key: `${input.file}:${base}`,
      file: input.file,
      baseOffset: base,
      text: input.text,
      language: input.language,
      authorship: input.authorship,
      audience: input.audience,
      title: input.title.slice(0, 200),
      rightsAssertion: input.rightsAssertion,
      ...(input.sourceDate ? { sourceDate: input.sourceDate } : {}),
      ...(input.authorRelation ? { authorRelation: input.authorRelation } : {}),
    });
    return;
  }
  let cursor = 0;
  while (cursor < input.text.length) {
    let end = Math.min(input.text.length, cursor + STORY_LIMIT);
    if (end < input.text.length) {
      const breakAt = input.text.lastIndexOf("\n", end);
      if (breakAt > cursor + 1000) end = breakAt + 1;
    }
    const text = input.text.slice(cursor, end);
    stories.push({
      key: `${input.file}:${base + cursor}`,
      file: input.file,
      baseOffset: base + cursor,
      text,
      language: input.language,
      authorship: input.authorship,
      audience: input.audience,
      title: input.title.slice(0, 200),
      rightsAssertion: input.rightsAssertion,
      ...(input.sourceDate ? { sourceDate: input.sourceDate } : {}),
      ...(input.authorRelation ? { authorRelation: input.authorRelation } : {}),
    });
    cursor = end;
  }
}

function audienceOf(value: string | undefined): StoryAudience {
  if (value === "friends" || value === "restricted" || value === "hidden") return value;
  return "family";
}

function authorshipOf(value: string | undefined): "SUBJECT" | "CONTRIBUTOR" {
  if (value === "THIRD_PARTY" || value === "MIXED") return "CONTRIBUTOR";
  return "SUBJECT";
}

function languageOf(values: string[] | undefined): "en" | "vi" | "mixed" {
  const list = values ?? [];
  if (list.length > 1) return "mixed";
  if (list[0] === "vi") return "vi";
  if (list[0] === "en") return "en";
  return "mixed";
}

function hashStories(stories: readonly PlannedStory[]): string {
  const body = stories.map((story) => `${story.key}\n${story.authorship}\n${story.audience}\n${sha(story.text)}`).join("\n");
  return sha(body);
}

function sha(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
