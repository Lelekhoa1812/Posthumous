"use client";

import type { StoryClaimItem } from "@posthumous/contracts/stories";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { errorSentence, postJson } from "./client";
import styles from "./stories.module.css";
import { useStoriesCopy } from "./use-stories-copy";

export type StoryClaimPoster = typeof postJson;

export function applyClaimRestricted(claims: readonly StoryClaimItem[], claimId: string): StoryClaimItem[] {
  return claims.map((claim) =>
    claim.id === claimId ? { ...claim, state: "RESTRICTED", canRestrict: false } : claim,
  );
}

export async function restrictStoryClaim(
  subjectId: string,
  claimId: string,
  poster: StoryClaimPoster = postJson,
): Promise<{ ok: true; claimId: string; reviewState: "RESTRICTED" } | { ok: false; error: string }> {
  const result = await poster(`/api/v1/claims/${claimId}/restrict`, { subjectId });
  if (!result.ok) return result;
  return { ok: true, claimId, reviewState: "RESTRICTED" };
}

export function StoryClaims({
  subjectId,
  claims,
  defaultOpen = false,
}: {
  subjectId: string;
  claims?: readonly StoryClaimItem[];
  defaultOpen?: boolean;
}) {
  const copy = useStoriesCopy();
  const [restrictedIds, setRestrictedIds] = useState<Record<string, true>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (!claims || claims.length === 0) return null;

  const effectiveClaims = Object.keys(restrictedIds).reduce<StoryClaimItem[]>(
    (acc, id) => applyClaimRestricted(acc, id),
    [...claims],
  );

  async function confirmRestrict(claimId: string) {
    setPendingId(claimId);
    setProblem(null);
    setStatusNotice(null);
    const result = await restrictStoryClaim(subjectId, claimId);
    setPendingId(null);
    if (!result.ok) {
      setProblem(errorSentence(copy, result.error));
      return;
    }
    setRestrictedIds((current) => ({ ...current, [claimId]: true }));
    setConfirmingId(null);
    setStatusNotice(copy.claimHiddenNotice);
  }

  return (
    <details className={styles.claimsBox} open={defaultOpen}>
      <summary className={styles.claimsSummary}>{copy.keptFactsHeading}</summary>
      {statusNotice ? (
        <p className={styles.status} role="status" aria-live="polite">
          {statusNotice}
        </p>
      ) : null}
      {problem ? (
        <p className={styles.note} role="alert">
          {problem}
        </p>
      ) : null}
      <ul className={styles.claimList}>
        {effectiveClaims.map((claim) => {
          const isHidden = claim.state === "RESTRICTED";
          const isConfirming = confirmingId === claim.id;
          const isPending = pendingId === claim.id;
          return (
            <li key={claim.id} className={styles.claimRow}>
              <div className={styles.claimBody}>
                <p className={styles.claimText}>{claim.text}</p>
                <span className={isHidden ? styles.claimBadgeHidden : styles.claimBadgeActive}>
                  {isHidden ? copy.claimHidden : copy.claimActive}
                </span>
              </div>
              {claim.canRestrict && !isHidden ? (
                isConfirming ? (
                  <div className={styles.inlineConfirm}>
                    <p className={styles.inlineConfirmText}>{copy.hideFromAnswersConfirm}</p>
                    <div className={styles.actions}>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isPending}
                        onClick={() => void confirmRestrict(claim.id)}
                      >
                        {copy.confirmHide}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => setConfirmingId(null)}
                      >
                        {copy.cancel}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.actions}>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={pendingId !== null}
                      onClick={() => {
                        setProblem(null);
                        setStatusNotice(null);
                        setConfirmingId(claim.id);
                      }}
                    >
                      {copy.hideFromAnswers}
                    </Button>
                  </div>
                )
              ) : null}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
