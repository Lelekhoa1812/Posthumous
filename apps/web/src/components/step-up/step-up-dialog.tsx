"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { StepUpRequestResponse, StepUpVerifyResponse } from "@posthumous/contracts";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import pageStyles from "@/components/app/page.module.css";
import { api } from "@/lib/client-api";
import type { AppLocale } from "@/lib/i18n/locale";
import { stepUpMessages, type StepUpMessages } from "@/lib/i18n/step-up";
import styles from "./step-up.module.css";

/** Mount this component only while the prompt should show: mounting sends the first code. */
type Props = {
  /** Closes the prompt without verifying. The privileged action is not retried. */
  onCancel: () => void;
  /** The code was accepted. The caller retries the privileged action now. */
  onVerified: () => void;
};

type Notice = { tone: "info" | "error"; text: string };

/** The page sets `<html lang>` from the locale cookie, so this follows the person's chosen language. */
function currentLocale(): AppLocale {
  if (typeof document === "undefined") return "en-AU";
  return document.documentElement.lang.toLowerCase().startsWith("vi") ? "vi-VN" : "en-AU";
}

function requestFailure(copy: StepUpMessages, code: string): string {
  return code === "step_up_rate_limited" ? copy.rateLimited : copy.unavailable;
}

function verifyFailure(copy: StepUpMessages, code: string, reasons: string[] | undefined): string {
  switch (code) {
    case "step_up_code_invalid": {
      const left = reasons?.find((r) => r.startsWith("attempts_left:"))?.split(":")[1];
      return left === undefined ? copy.invalid : `${copy.invalid} ${copy.attemptsLeft.replace("{count}", left)}`;
    }
    case "step_up_locked":
      return copy.locked;
    case "step_up_required":
      return copy.expired;
    default:
      return copy.unavailable;
  }
}

/**
 * Asks for the six-digit code Neon Auth emailed to the signed-in account. Opens when a privileged call returns
 * step_up_required. A correct code calls `onVerified`, and the caller retries the action.
 */
export function StepUpDialog({ onCancel, onVerified }: Props) {
  const copy = stepUpMessages(currentLocale());
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const startedRef = useRef(false);

  const sendNewCode = useCallback(async () => {
    setSending(true);
    setNotice(null);
    const res = await api<StepUpRequestResponse>("/step-up/request", { method: "POST" });
    setSending(false);
    setNotice(res.ok ? { tone: "info", text: copy.sent } : { tone: "error", text: requestFailure(copy, res.code) });
  }, [copy]);

  // Mounted once per opening, so this sends one code. React strict mode runs effects twice in development: the ref guards it.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void sendNewCode();
  }, [sendNewCode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code) || verifying) return;
    setVerifying(true);
    setNotice(null);
    const res = await api<StepUpVerifyResponse>("/step-up/verify", { json: { code } });
    setVerifying(false);
    if (res.ok) {
      setCode("");
      onVerified();
      return;
    }
    setCode("");
    setNotice({ tone: "error", text: verifyFailure(copy, res.code, res.reasons) });
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="step-up-title" className={styles.dialog}>
      <h3 id="step-up-title" className={styles.title}>
        {copy.title}
      </h3>
      <p className={pageStyles.muted}>{copy.lead}</p>
      <form onSubmit={verify} noValidate className={styles.form}>
        <Field
          label={copy.codeLabel}
          hint={copy.codeHint}
          name="step-up-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          autoFocus
        />
        <div className={styles.actions}>
          <Button type="submit" disabled={verifying || code.length !== 6}>
            {copy.verify}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {copy.cancel}
          </Button>
        </div>
      </form>
      <div className={styles.footer}>
        <p role="status" aria-live="polite" className={notice?.tone === "error" ? styles.error : styles.info}>
          {sending ? copy.sending : notice?.text ?? ""}
        </p>
        <Button type="button" variant="ghost" onClick={() => void sendNewCode()} disabled={sending}>
          {copy.resend}
        </Button>
      </div>
    </div>
  );
}
