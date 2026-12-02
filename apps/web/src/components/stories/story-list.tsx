"use client";

import { nextKeeperAction, type StoryDesk } from "@posthumous/contracts/stories";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { errorSentence, postJson } from "./client";
import styles from "./stories.module.css";
import { useStoriesCopy } from "./use-stories-copy";

export function StoryList({ subjectId, desk }: { subjectId: string; desk: StoryDesk }) {
  const copy = useStoriesCopy();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const action = nextKeeperAction(desk.access, desk.counts);
  const base = `/app/m/${subjectId}/stories`;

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

  return (
    <div className={styles.stack}>
      {desk.stories.length === 0 ? <p className={styles.live}>{copy.empty}</p> : null}
      {action === "wait" ? (
        <p className={styles.live} role="status">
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
      </div>
      {desk.stories.length > 0 ? (
        <ul className={styles.list}>
          {desk.stories.map((story) => (
            <li key={story.assetId} className={styles.item}>
              <p className={styles.itemTitle}>{story.title ?? copy.untitled}</p>
              <p className={styles.status}>{copy.phase(story.phase)}</p>
              {story.authorship === "CONTRIBUTOR" ? <p className={styles.status}>{copy.familyTold}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
