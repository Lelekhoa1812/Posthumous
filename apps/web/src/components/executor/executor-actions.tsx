"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client-api";
import type { ExecutorMessages } from "@/lib/i18n/executor";

type Props = {
  subjectId: string;
  frozen: boolean;
  copy: Pick<ExecutorMessages, "freezeAction" | "restoreAction" | "busy" | "actionFailed">;
};

/**
 * Freeze or restore through the existing lifecycle routes. Both run the service's own ABAC and step-up checks.
 * A `step_up_required` answer opens the shared step-up dialog and then retries the same action once.
 */
export function ExecutorActions({ subjectId, frozen, copy }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ run: () => Promise<void> } | null>(null);

  async function change(event: "freeze" | "restore") {
    setBusy(true);
    setError(null);
    const res = await api(`/memorials/${subjectId}/${event}`, { method: "POST", json: {} });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setRetry({ run: () => change(event) });
        return;
      }
      setError(copy.actionFailed);
      return;
    }
    router.refresh();
  }

  const event = frozen ? "restore" : "freeze";
  return (
    <div>
      <Button variant={frozen ? "secondary" : "danger"} disabled={busy} onClick={() => void change(event)}>
        {busy ? copy.busy : frozen ? copy.restoreAction : copy.freezeAction}
      </Button>
      {error ? (
        <p role="alert" style={{ marginTop: "var(--ph-space-2, 0.5rem)" }}>
          {error}
        </p>
      ) : null}
      {retry ? (
        <StepUpDialog
          onCancel={() => setRetry(null)}
          onVerified={() => {
            const run = retry.run;
            setRetry(null);
            void run();
          }}
        />
      ) : null}
    </div>
  );
}
