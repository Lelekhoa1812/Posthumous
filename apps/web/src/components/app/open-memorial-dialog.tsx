"use client";

import { POSTHUMOUS_TERMS_VERSION } from "@posthumous/contracts/voice";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
import { useLocale } from "@/components/locale/locale-provider";
import { api } from "@/lib/client-api";
import { reasonText } from "@/lib/i18n/messages";
import styles from "./forms.module.css";

/** The short posthumous terms (ADR 0008). Modest by design: three facts and one choice. */
export function OpenMemorialDialog({
  subjectId,
  open,
  onClose,
  onOpened,
}: {
  subjectId: string;
  open: boolean;
  onClose: () => void;
  onOpened: (includeVoice: boolean) => void;
}) {
  const { messages: t, locale } = useLocale();
  const [includeVoice, setIncludeVoice] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stepUpOpen, setStepUpOpen] = useState(false);

  async function accept() {
    setPending(true);
    setError(null);
    const res = await api(`/memorials/${subjectId}/open`, { json: { termsVersion: POSTHUMOUS_TERMS_VERSION, includeVoice } });
    setPending(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setStepUpOpen(true);
        return;
      }
      setError(res.code === "offline" ? t.errOffline : reasonText(locale, res.code));
      return;
    }
    onOpened(includeVoice);
  }

  if (open && stepUpOpen) {
    return (
      <StepUpDialog
        onCancel={() => setStepUpOpen(false)}
        onVerified={() => {
          setStepUpOpen(false);
          void accept();
        }}
      />
    );
  }

  return (
    <Dialog
      open={open}
      title={t.termsTitle}
      onClose={pending ? () => undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {t.termsCancel}
          </Button>
          <Button onClick={accept} disabled={pending}>
            {pending ? t.opening : t.termsAccept}
          </Button>
        </>
      }
    >
      <ul className={styles.terms}>
        <li>{t.termsBody1}</li>
        <li>{t.termsBody2}</li>
        <li>{t.termsBody3}</li>
      </ul>
      <label className={styles.check}>
        <input type="checkbox" checked={includeVoice} onChange={(e) => setIncludeVoice(e.target.checked)} />
        <span>{t.termsIncludeVoice}</span>
      </label>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
