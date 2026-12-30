"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client-api";

type Props = { subjectId: string; label: string; busyLabel: string; failedLabel: string; noEvidenceLabel: string };

export function BuildDraftButton({ subjectId, label, busyLabel, failedLabel, noEvidenceLabel }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function build() {
    setBusy(true);
    setError(null);
    const res = await api(`/memorials/${subjectId}/persona/drafts`, { method: "POST", json: {} });
    setBusy(false);
    if (!res.ok) return setError(res.code === "no_style_evidence" ? noEvidenceLabel : failedLabel);
    router.refresh();
  }

  return (
    <div>
      <Button type="button" disabled={busy} onClick={() => void build()}>
        {busy ? busyLabel : label}
      </Button>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
