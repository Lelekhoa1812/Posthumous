"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PeopleMessages } from "@/lib/i18n/people";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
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

  return (
    <>
      <p className={pageStyles.muted}>
        <Button variant="ghost" onClick={() => setConfirming(true)}>
          {copy.leaveAction}
        </Button>
      </p>
      <Dialog
        open={confirming}
        title={copy.confirmLeaveTitle}
        onClose={busy ? () => undefined : () => setConfirming(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
              {copy.cancel}
            </Button>
            <Button variant="danger" onClick={() => void leave()} disabled={busy}>
              {copy.yesContinue}
            </Button>
          </>
        }
      >
        <p className={pageStyles.muted}>{copy.confirmLeaveBody}</p>
        {failed ? (
          <p className={styles.error} role="alert" style={{ marginTop: "var(--ph-space-3)" }}>
            {copy.leaveFailed}
          </p>
        ) : null}
      </Dialog>
    </>
  );
}
