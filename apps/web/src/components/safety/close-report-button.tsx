"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";

/** Steward action. Closing an already closed report returns 409 and the button shows the failure. */
export function CloseReportButton({ reportId, label, failedLabel }: { reportId: string; label: string; failedLabel: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function close() {
    setBusy(true);
    setFailed(false);
    const res = await api(`/reports/${reportId}/close`, { json: {} });
    setBusy(false);
    if (!res.ok) {
      setFailed(true);
      return;
    }
    router.refresh();
  }

  return (
    <>
      <Button variant="ghost" onClick={() => void close()} disabled={busy}>
        {label}
      </Button>
      {failed ? <span role="alert">{failedLabel}</span> : null}
    </>
  );
}
