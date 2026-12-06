"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PeopleMessages } from "@/lib/i18n/people";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import pageStyles from "@/components/app/page.module.css";
import styles from "./people.module.css";

type NavigationRouter = Pick<ReturnType<typeof useRouter>, "push" | "refresh">;

export async function completeLeaveMemorial(subjectId: string, router: NavigationRouter): Promise<boolean> {
  const res = await api(`/memorials/${subjectId}/people/leave`, { json: {} });
  if (!res.ok) return false;
  router.push("/app");
  router.refresh();
  return true;
}

/** A listener leaves a memorial on their own (mission X5). Shown only to people who do not manage the memorial. */
export function LeaveMemorial({ subjectId, copy }: { subjectId: string; copy: PeopleMessages }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function leave() {
    setBusy(true);
    setFailed(false);
    const ok = await completeLeaveMemorial(subjectId, router);
    if (!ok) {
      setBusy(false);
      setFailed(true);
    }
  }

  if (!confirming) {
    return (
      <p className={pageStyles.muted}>
        <Button variant="ghost" onClick={() => setConfirming(true)}>
          {copy.leaveAction}
        </Button>
      </p>
    );
  }
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="leave-title" className={styles.dialog}>
      <h3 id="leave-title">{copy.confirmLeaveTitle}</h3>
      <p className={pageStyles.muted}>{copy.confirmLeaveBody}</p>
      {failed ? <p role="alert">{copy.leaveFailed}</p> : null}
      <div className={styles.linkActions}>
        <Button variant="danger" onClick={() => void leave()} disabled={busy}>
          {copy.yesContinue}
        </Button>
        <Button variant="ghost" onClick={() => setConfirming(false)}>
          {copy.cancel}
        </Button>
      </div>
    </div>
  );
}
