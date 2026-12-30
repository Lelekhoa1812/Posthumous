"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { UploadListItem, UploadListView } from "@posthumous/services";
import { Button } from "@/components/ui/button";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { api } from "@/lib/client-api";
import type { AppLocale } from "@/lib/i18n/locale";
import { uploadStateLabel, uploadsCopy, type UploadsCopy } from "@/lib/i18n/uploads";
import styles from "./files.module.css";

const TONE: Record<string, StatusTone> = { REVIEW_REQUIRED: "warn", APPROVED: "ok", REJECTED: "danger", FAILED: "danger" };
const OPENABLE = new Set(["REVIEW_REQUIRED", "APPROVED"]);

function sizeText(bytes: number, locale: string): string {
  const [value, unit] = bytes >= 1024 * 1024 ? [bytes / (1024 * 1024), "megabyte"] : [bytes / 1024, "kilobyte"];
  return new Intl.NumberFormat(locale, { style: "unit", unit, maximumFractionDigits: 1 }).format(value);
}

function FileRow({ subjectId, file, canReview, copy, locale }: {
  subjectId: string;
  file: UploadListItem;
  canReview: boolean;
  copy: UploadsCopy;
  locale: AppLocale;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function decide(decision: "APPROVE" | "REJECT") {
    if (decision === "REJECT" && !window.confirm(copy.confirmDontKeep)) return;
    setBusy(true);
    setFailed(false);
    const res = await api(`/memorials/${subjectId}/files/${file.assetId}/decision`, { json: { decision } });
    setBusy(false);
    if (!res.ok) return setFailed(true);
    router.refresh();
  }

  const added = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(file.createdAt));
  const failure = file.failureCode && file.failureCode in copy.failures ? copy.failures[file.failureCode as keyof UploadsCopy["failures"]] : null;

  return (
    <li className={styles.row}>
      <div className={styles.about}>
        <p className={styles.name}>{file.filename ?? copy.unnamed}</p>
        <p className={styles.meta}>
          {[sizeText(file.sizeBytes, locale), added, file.mine ? copy.addedByYou : null].filter(Boolean).join(" · ")}
        </p>
        <StatusPill tone={TONE[file.state] ?? "neutral"}>{uploadStateLabel(copy, file.state)}</StatusPill>
        {failure ? <p className={styles.meta}>{failure}</p> : null}
        {failed ? <p role="alert">{copy.decisionFailed}</p> : null}
      </div>
      <div className={styles.actions}>
        {OPENABLE.has(file.state) ? (
          // A plain link: the route checks access again and redirects to a short-lived download.
          <a className={styles.download} href={`/api/v1/memorials/${subjectId}/files/${file.assetId}/download`}>
            {copy.download}
          </a>
        ) : null}
        {canReview && file.state === "REVIEW_REQUIRED" ? (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void decide("APPROVE")}>
              {copy.keep}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void decide("REJECT")}>
              {copy.dontKeep}
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

export function FileList({ subjectId, view, locale }: { subjectId: string; view: UploadListView; locale: AppLocale }) {
  const copy = uploadsCopy(locale);
  if (view.uploads.length === 0) return <p>{copy.filesEmpty}</p>;
  return (
    <ul className={styles.list}>
      {view.uploads.map((file) => (
        <FileRow key={file.assetId} subjectId={subjectId} file={file} canReview={view.canReview} copy={copy} locale={locale} />
      ))}
    </ul>
  );
}
