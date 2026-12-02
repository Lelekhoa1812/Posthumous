"use client";

import type { StorySnapshotPreview } from "@posthumous/contracts/stories";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { errorSentence, postJson } from "./client";
import styles from "./stories.module.css";
import { useStoriesCopy } from "./use-stories-copy";

function isPreview(value: unknown): value is StorySnapshotPreview {
  return Boolean(value && typeof value === "object" && "integrityOk" in value && "passages" in value);
}

export function StoryPublish({
  subjectId,
  kept,
  shared,
  privateFacts,
}: {
  subjectId: string;
  kept: number;
  shared: boolean;
  privateFacts: number;
}) {
  const copy = useStoriesCopy();
  const [preview, setPreview] = useState<StorySnapshotPreview | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function check() {
    setPending(true);
    setProblem(null);
    const result = await postJson(`/api/v1/memorials/${subjectId}/snapshots`, {});
    setPending(false);
    if (!result.ok || !isPreview(result.data)) {
      setProblem(errorSentence(copy, result.ok ? "failed" : result.error));
      return;
    }
    setPreview(result.data);
  }

  async function share() {
    if (!preview?.snapshotId || !preview.integrityOk) return;
    setPending(true);
    setProblem(null);
    const result = await postJson(`/api/v1/memorials/${subjectId}/snapshots/${preview.snapshotId}/publish`, {});
    setPending(false);
    if (!result.ok) {
      setProblem(errorSentence(copy, result.error));
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <div className={styles.stack}>
        <p className={styles.live} role="status">
          {copy.sharedNow}
        </p>
        <ButtonLink href={`/app/m/${subjectId}/stories`}>{copy.backToStories}</ButtonLink>
      </div>
    );
  }

  if (kept === 0) {
    return (
      <div className={styles.stack}>
        <p className={styles.live}>{copy.nothingReady}</p>
        <ButtonLink href={`/app/m/${subjectId}/stories/new`}>{copy.add}</ButtonLink>
      </div>
    );
  }

  const ready = preview?.integrityOk && preview.snapshotId && preview.passages + preview.facts > 0;
  return (
    <div className={styles.stack}>
      {shared && !preview ? <p className={styles.status}>{copy.alreadyShared}</p> : null}
      {preview ? (
        <>
          <p className={styles.live} role="status">
            {preview.passages + preview.facts === 0 ? copy.nothingReady : copy.askAbout(preview.passages, preview.facts)}
          </p>
          {preview.privateFacts > 0 ? <p className={styles.status}>{copy.privateLine(preview.privateFacts)}</p> : null}
          <p className={styles.status}>{preview.integrityOk && preview.passages + preview.facts > 0 ? copy.holdTogether : copy.checkFailed}</p>
        </>
      ) : privateFacts > 0 ? (
        <p className={styles.status}>{copy.privateLine(privateFacts)}</p>
      ) : null}
      {problem ? (
        <p className={styles.note} role="alert">
          {problem}
        </p>
      ) : null}
      <div className={styles.actions}>
        {ready ? (
          <Button type="button" onClick={() => void share()} disabled={pending}>
            {copy.share}
          </Button>
        ) : (
          <Button type="button" onClick={() => void check()} disabled={pending}>
            {copy.seeAsk}
          </Button>
        )}
      </div>
    </div>
  );
}
