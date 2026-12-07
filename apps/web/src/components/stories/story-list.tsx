"use client";

import { nextKeeperAction, type StoryCard, type StoryDesk } from "@posthumous/contracts/stories";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { errorSentence, getJson, postJson } from "./client";
import { buildStoryPageUrl, isStoryDeskPage, mergeStoryPages } from "./pagination";
import { StoryClaims } from "./story-claims";
import styles from "./stories.module.css";
import { useStoriesCopy } from "./use-stories-copy";

export function StoryList({ subjectId, desk }: { subjectId: string; desk: StoryDesk }) {
  const copy = useStoriesCopy();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [extraStories, setExtraStories] = useState<StoryCard[]>([]);
  const [pageCursor, setPageCursor] = useState<{ hasMore: boolean; nextOffset: number | null } | null>(null);
  const action = nextKeeperAction(desk.access, desk.counts);
  const base = `/app/m/${subjectId}/stories`;

  const allStories = mergeStoryPages(desk.stories, extraStories);
  const hasMore = pageCursor ? pageCursor.hasMore : Boolean(desk.hasMore);
  const nextOffset = pageCursor ? pageCursor.nextOffset : (desk.nextOffset ?? null);

  async function retry() {
    if (!desk.attentionAssetId) return;
    setPending(true);
    setProblem(null);
    const result = await postJson(`/api/v1/memorials/${subjectId}/stories/${desk.attentionAssetId}/extract`, {});
    setPending(false);
    if (!result.ok) {
      setProblem(errorSentence(copy, result.error));
      return;
    }
    router.refresh();
  }

  async function loadMore() {
    if (loadingMore || !hasMore || nextOffset === null) return;
    setLoadingMore(true);
    setProblem(null);
    const result = await getJson(buildStoryPageUrl(subjectId, nextOffset));
    setLoadingMore(false);
    if (!result.ok || !isStoryDeskPage(result.data)) {
      setProblem(errorSentence(copy, result.ok ? "failed" : result.error));
      return;
    }
    const page = result.data;
    setExtraStories((current) => mergeStoryPages(current, page.stories));
    setPageCursor({
      hasMore: Boolean(page.hasMore),
      nextOffset: typeof page.nextOffset === "number" ? page.nextOffset : null,
    });
  }

  return (
    <div className={styles.stack}>
      {allStories.length === 0 ? <p className={styles.live}>{copy.empty}</p> : null}
      {action === "wait" ? (
        <p className={styles.live} role="status" aria-live="polite">
          {copy.wait}
        </p>
      ) : null}
      {problem ? (
        <p className={styles.note} role="alert">
          {problem}
        </p>
      ) : null}
      <div className={styles.actions}>
        {action === "add" ? (
          <ButtonLink href={`${base}/new`}>{copy.add}</ButtonLink>
        ) : null}
        {action === "review" ? (
          <ButtonLink href={`${base}/review`}>{copy.review}</ButtonLink>
        ) : null}
        {action === "publish" ? (
          <ButtonLink href={`${base}/publish`}>{copy.share}</ButtonLink>
        ) : null}
        {action === "retry" ? (
          <Button type="button" onClick={() => void retry()} disabled={pending}>
            {copy.retry}
          </Button>
        ) : null}
        {action !== "add" && desk.access.add ? (
          <ButtonLink href={`${base}/new`} variant="secondary">
            {copy.add}
          </ButtonLink>
        ) : null}
        {action !== "review" && desk.access.review && desk.counts.ready > 0 ? (
          <ButtonLink href={`${base}/review`} variant="secondary">
            {copy.review}
          </ButtonLink>
        ) : null}
        {action !== "publish" && desk.access.publish && desk.counts.kept > 0 && !desk.shared ? (
          <ButtonLink href={`${base}/publish`} variant="secondary">
            {copy.share}
          </ButtonLink>
        ) : null}
      </div>
      {allStories.length > 0 ? (
        <ul className={styles.list}>
          {allStories.map((story) => (
            <li key={story.assetId} className={styles.item}>
              <p className={styles.itemTitle}>{story.title ?? copy.untitled}</p>
              <p className={styles.status}>{copy.phase(story.phase)}</p>
              {story.authorship === "CONTRIBUTOR" ? <p className={styles.status}>{copy.familyTold}</p> : null}
              {story.phase === "kept" && story.claims && story.claims.length > 0 ? (
                <StoryClaims subjectId={subjectId} claims={story.claims} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {hasMore ? (
        <div className={styles.actions}>
          <Button type="button" variant="secondary" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? copy.loadingMore : copy.loadMore}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
