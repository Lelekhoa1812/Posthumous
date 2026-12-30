"use client";

import { useState } from "react";
import type { PersonaPreview } from "@posthumous/services";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client-api";
import type { PersonaMessages } from "@/lib/i18n/persona";
import styles from "./persona.module.css";

type Labels = Pick<
  PersonaMessages,
  "preview" | "previewing" | "previewOriginal" | "previewGenerated" | "previewEmpty" | "previewLimited" | "approveFailed"
>;

/** Original and generated text side by side, each labelled, so neither is mistaken for the other. */
export function PreviewPanel({ subjectId, versionId, copy }: { subjectId: string; versionId: string; copy: Labels }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PersonaPreview | null>(null);

  async function compare() {
    setBusy(true);
    setError(null);
    const res = await api<PersonaPreview>(`/memorials/${subjectId}/persona/${versionId}/preview`, { method: "POST", json: {} });
    setBusy(false);
    if (!res.ok) return setError(res.code === "rate_limited" ? copy.previewLimited : copy.approveFailed);
    setPreview(res.data);
  }

  return (
    <div className={styles.block}>
      <Button type="button" variant="secondary" disabled={busy} onClick={() => void compare()}>
        {busy ? copy.previewing : copy.preview}
      </Button>
      {error ? <p role="alert">{error}</p> : null}
      <div aria-live="polite">
        {preview && preview.lines.length === 0 ? <p className={styles.muted}>{copy.previewEmpty}</p> : null}
        {preview?.lines.map((line, index) => (
          <dl key={index} className={styles.compare}>
            <div>
              <dt>{copy.previewOriginal}</dt>
              <dd>{line.original}</dd>
            </div>
            <div>
              <dt>{copy.previewGenerated}</dt>
              <dd>{line.generated}</dd>
            </div>
          </dl>
        ))}
      </div>
    </div>
  );
}
