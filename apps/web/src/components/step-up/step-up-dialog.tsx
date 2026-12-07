"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import type {
  PasskeyChallengeResponse,
  PasskeyListResponse,
  StepUpRequestResponse,
  StepUpVerifyResponse,
} from "@posthumous/contracts";
import pageStyles from "@/components/app/page.module.css";
import { useLocale } from "@/components/locale/locale-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { api } from "@/lib/client-api";
import { stepUpMessages, type StepUpMessages } from "@/lib/i18n/step-up";
import styles from "./step-up.module.css";

/** Mount this component only while the prompt should show. Mounting sends an email code unless a passkey is enrolled. */
type Props = {
  /** Closes the prompt without verifying. The privileged action is not retried. */
  onCancel: () => void;
  /** The code or passkey was accepted. The caller retries the privileged action now. */
  onVerified: () => void;
};

type Notice = { tone: "info" | "error"; text: string };
/** `checking` until the passkey list is read; `passkey` offers the device; `email` shows the code form. */
type Mode = "checking" | "passkey" | "email";

function requestFailure(copy: StepUpMessages, code: string): string {
  if (code === "offline") return copy.offline;
  return code === "step_up_rate_limited" ? copy.rateLimited : copy.unavailable;
}

function verifyFailure(copy: StepUpMessages, code: string, reasons: string[] | undefined): string {
  switch (code) {
    case "offline":
      return copy.offline;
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
 * Confirms a sensitive change. When the account has an active passkey, offers it first and sends no email. Otherwise
 * (or on request) sends the six-digit code Neon Auth emailed. A successful check calls `onVerified`, and the caller
 * retries the action.
 */
export function StepUpDialog({ onCancel, onVerified }: Props) {
  const { locale } = useLocale();
  const copy = stepUpMessages(locale);
  const [mode, setMode] = useState<Mode>("checking");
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

  // Decide once per opening: a passkey when one is enrolled, otherwise one emailed code. The ref guards strict mode.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      const list = await api<PasskeyListResponse>("/passkeys", { method: "GET" });
      if (list.ok && list.data.available && list.data.passkeys.length > 0) {
        setMode("passkey");
        return;
      }
      setMode("email");
      await sendNewCode();
    })();
  }, [sendNewCode]);

  async function chooseEmail() {
    setMode("email");
    await sendNewCode();
  }

  async function signInWithPasskey() {
    if (verifying) return;
    setVerifying(true);
    setNotice(null);
    const opts = await api<PasskeyChallengeResponse>("/step-up/passkey/options", { method: "POST" });
    if (!opts.ok) {
      setVerifying(false);
      setNotice({ tone: "error", text: opts.code === "offline" ? copy.offline : copy.passkeyFailed });
      return;
    }
    let response;
    try {
      response = await startAuthentication({ optionsJSON: opts.data.options as unknown as PublicKeyCredentialRequestOptionsJSON });
    } catch {
      setVerifying(false);
      setNotice({ tone: "error", text: copy.passkeyCancelled });
      return;
    }
    const res = await api<StepUpVerifyResponse>("/step-up/passkey/verify", {
      json: { challengeId: opts.data.challengeId, response },
    });
    setVerifying(false);
    if (res.ok) {
      onVerified();
      return;
    }
    setNotice({ tone: "error", text: copy.passkeyFailed });
  }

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
    <Dialog open title={copy.title} onClose={verifying ? () => undefined : onCancel}>
      <div className={styles.body}>
        {mode === "passkey" ? (
          <>
            <p className={pageStyles.muted}>{copy.passkeyLead}</p>
            <div className={styles.actions}>
              <Button type="button" onClick={() => void signInWithPasskey()} disabled={verifying}>
                {copy.usePasskey}
              </Button>
              <Button type="button" variant="ghost" onClick={onCancel} disabled={verifying}>
                {copy.cancel}
              </Button>
            </div>
            <div className={styles.footer}>
              <p role="status" aria-live="polite" className={notice?.tone === "error" ? styles.error : styles.info}>
                {notice?.text ?? ""}
              </p>
              <Button type="button" variant="ghost" onClick={() => void chooseEmail()} disabled={verifying}>
                {copy.emailInstead}
              </Button>
            </div>
          </>
        ) : mode === "checking" ? (
          <p className={pageStyles.muted} role="status">
            {copy.sending}
          </p>
        ) : (
          <>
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
                <Button type="button" variant="ghost" onClick={onCancel} disabled={verifying}>
                  {copy.cancel}
                </Button>
              </div>
            </form>
            <div className={styles.footer}>
              <p role="status" aria-live="polite" className={notice?.tone === "error" ? styles.error : styles.info}>
                {sending ? copy.sending : notice?.text ?? ""}
              </p>
              <Button type="button" variant="ghost" onClick={() => void sendNewCode()} disabled={sending || verifying}>
                {copy.resend}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
