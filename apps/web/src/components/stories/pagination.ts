import { STORY_PAGE_DEFAULT_LIMIT, type StoryCard, type StoryDesk } from "@posthumous/contracts/stories";

export function buildStoryPageUrl(subjectId: string, offset: number, limit = STORY_PAGE_DEFAULT_LIMIT): string {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.floor(offset));
  return `/api/v1/memorials/${encodeURIComponent(subjectId)}/stories?limit=${safeLimit}&offset=${safeOffset}`;
}

export function mergeStoryPages(existing: readonly StoryCard[], incoming: readonly StoryCard[]): StoryCard[] {
  if (incoming.length === 0) return [...existing];
  const seen = new Set(existing.map((story) => story.assetId));
  const merged = [...existing];
  for (const story of incoming) {
    if (!seen.has(story.assetId)) {
      seen.add(story.assetId);
      merged.push(story);
    }
  }
  return merged;
}

export function isStoryDeskPage(value: unknown): value is Pick<StoryDesk, "stories" | "hasMore" | "nextOffset"> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return Array.isArray(candidate.stories);
}
