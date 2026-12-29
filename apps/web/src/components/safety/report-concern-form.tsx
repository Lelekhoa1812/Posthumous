"use client";

import { useState } from "react";
import { api } from "@/lib/client-api";
import type { SafetyMessages } from "@/lib/i18n/safety";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import formStyles from "@/components/app/forms.module.css";
import pageStyles from "@/components/app/page.module.css";

const CATEGORY_KEYS = ["UNSAFE", "INACCURATE", "IMPERSONATION", "PRIVACY", "OTHER"] as const;
type Category = (typeof CATEGORY_KEYS)[number];

/** Any member of this memorial can send a report. The note is sent once and never echoed back to the page. */
export function ReportConcernForm({ subjectId, copy }: { subjectId: string; copy: SafetyMessages }) {
  const [category, setCategory] = useState<Category>("OTHER");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"idle" | "sent" | "failed" | "cap">("idle");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus("idle");
    const trimmed = note.trim();
    const res = await api(`/memorials/${subjectId}/reports`, {
      json: trimmed ? { category, note: trimmed } : { category },
    });
    setBusy(false);
    if (res.ok) {
      setNote("");
      setStatus("sent");
      return;
    }
    setStatus(res.status === 429 ? "cap" : "failed");
  }

  return (
    <section aria-labelledby="report-concern-title" className={formStyles.fieldset}>
      <h2 id="report-concern-title" className={pageStyles.sectionTitle}>
        {copy.reportTitle}
      </h2>
      <p className={pageStyles.muted}>{copy.reportLead}</p>
      <form onSubmit={(e) => void submit(e)} noValidate className={formStyles.form}>
        <div className={formStyles.fieldset}>
          <label htmlFor="report-category" className={formStyles.label}>
            {copy.reportCategory}
          </label>
          <select id="report-category" className={formStyles.select} value={category} onChange={(e) => setCategory(e.target.value as Category)} disabled={busy}>
            {CATEGORY_KEYS.map((key) => (
              <option key={key} value={key}>
                {copy.categories[key]}
              </option>
            ))}
          </select>
        </div>
        <Field
          label={copy.reportNote}
          hint={copy.reportNoteHint}
          name="note"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />
        <Button type="submit" disabled={busy}>
          {copy.reportSubmit}
        </Button>
      </form>
      {status === "sent" ? <p role="status">{copy.reportSent}</p> : null}
      {status === "failed" ? <p role="alert">{copy.reportFailed}</p> : null}
      {status === "cap" ? <p role="alert">{copy.reportCapReached}</p> : null}
    </section>
  );
}
