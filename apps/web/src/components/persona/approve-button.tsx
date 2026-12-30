"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client-api";

type Props = { subjectId: string; versionId: string; label: string; busyLabel: string; failedLabel: string };

/** Approves one draft. The service checks step-up, access and eligibility; a step-up answer retries once. */
export function ApprovePersonaButton({ subjectId, versionId, label, busyLabel, failedLabel }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [needsStepUp, setNeedsStepUp] = useState(false);

  async function approve() {
    setBusy(true);
    setFailed(false);
    const res = await api(`/memorials/${subjectId}/persona/${versionId}/approve`, { method: "POST", json: {} });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") return setNeedsStepUp(true);
      return setFailed(true);
    }
    router.refresh();
  }

  return (
    <div>
      <Button type="button" disabled={busy} onClick={() => void approve()}>
        {busy ? busyLabel : label}
      </Button>
      {failed ? <p role="alert">{failedLabel}</p> : null}
      {needsStepUp ? (
        <StepUpDialog
          onCancel={() => setNeedsStepUp(false)}
          onVerified={() => {
            setNeedsStepUp(false);
            void approve();
          }}
        />
      ) : null}
    </div>
  );
}
