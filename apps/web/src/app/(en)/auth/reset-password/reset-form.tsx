"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { authClient } from "@/lib/auth/client";
import { resetPasswordStep, type ResetStep } from "@/lib/auth/reset-password";
import type { AuthMessages } from "@/lib/i18n/messages";
import styles from "../auth.module.css";

export function ResetForm({ copy }: { copy: AuthMessages }) {
  const [step, setStep] = useState<ResetStep>({ name: "email" });
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const form = new FormData(event.currentTarget);
    setStep(
      await resetPasswordStep(authClient.emailOtp, step, {
        email: String(form.get("email") ?? ""),
        code: String(form.get("code") ?? "").trim(),
        password: String(form.get("password") ?? ""),
      }),
    );
    setPending(false);
  }

  if (step.name === "done") {
    return (
      <div className={styles.form}>
        <p role="status">{copy.authResetDone}</p>
        <p className={styles.switch}>
          <Link href="/auth/sign-in">{copy.authResetBack}</Link>
        </p>
      </div>
    );
  }

  const error = step.error === "code" ? copy.authResetBadCode : step.error === "password" ? copy.authErrPasswordShort : step.error === "failed" ? copy.authResetFailed : null;

  return (
    <form className={styles.form} onSubmit={onSubmit} aria-busy={pending}>
      {step.name === "email" ? (
        <Field key="email" className={styles.control} label={copy.authEmailLabel} name="email" type="email" autoComplete="email" required />
      ) : (
        <>
          <p role="status">{copy.authResetSent}</p>
          <Field
            key="code"
            className={styles.control}
            label={copy.authResetCodeLabel}
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
          />
          <Field
            key="password"
            className={styles.control}
            label={copy.authResetNewPassword}
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </>
      )}
      {error ? (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      ) : null}
      <Button className={styles.submit} type="submit" variant="primary" fullWidth disabled={pending}>
        {pending ? copy.authPleaseWait : step.name === "email" ? copy.authResetSend : copy.authResetAction}
      </Button>
      <p className={styles.switch}>
        <Link href="/auth/sign-in">{copy.authResetBack}</Link>
      </p>
    </form>
  );
}
