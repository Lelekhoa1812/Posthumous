"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { authClient } from "@/lib/auth/client";
import { authHref } from "@/lib/auth/return-path";
import { legalPath } from "@/lib/i18n/legal";
import type { AppLocale } from "@/lib/i18n/locale";
import type { AuthMessages } from "@/lib/i18n/messages";
import styles from "./auth.module.css";

type Mode = "sign-in" | "sign-up";

/** Maps Better Auth error codes/messages to localized plain-language copy so English errors never leak in VI. */
export function localizeAuthError(error: unknown, mode: Mode, copy: AuthMessages): string {
  const fallback = mode === "sign-up" ? copy.authSignUpFailed : copy.authSignInFailed;
  const code =
    error && typeof error === "object" && "code" in error && typeof error.code === "string"
      ? error.code.toUpperCase()
      : "";
  const raw =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message
        : "";

  if (
    code === "INVALID_EMAIL_OR_PASSWORD" ||
    code === "INVALID_CREDENTIALS" ||
    /invalid\s+(email|password|credentials)/i.test(raw)
  ) {
    return copy.authErrInvalidCredentials;
  }
  if (
    code === "USER_ALREADY_EXISTS" ||
    code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" ||
    /already\s+exists|duplicate\s+email/i.test(raw)
  ) {
    return copy.authErrEmailExists;
  }
  if (code === "PASSWORD_TOO_SHORT" || /password.*(too short|at least)/i.test(raw)) {
    return copy.authErrPasswordShort;
  }
  if (code === "TOO_MANY_REQUESTS" || /too many|rate limit/i.test(raw)) {
    return copy.authErrTooMany;
  }
  if (
    error instanceof TypeError ||
    /failed to fetch|networkerror|network request failed|load failed/i.test(raw)
  ) {
    return copy.authErrOffline;
  }
  return fallback;
}

export function CredentialsForm({
  mode,
  copy,
  returnTo,
  locale = "en-AU",
}: {
  mode: Mode;
  copy: AuthMessages;
  returnTo: string;
  locale?: AppLocale;
}) {
  const router = useRouter();
  const passwordId = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const signUp = mode === "sign-up";
  const hintId = signUp ? `${passwordId}-hint` : undefined;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "");

    try {
      if (signUp) {
        const result = await authClient.signUp.email({
          email,
          password,
          name,
          callbackURL: returnTo,
        });
        if (result.error) {
          setError(localizeAuthError(result.error, mode, copy));
          setPending(false);
          return;
        }
        router.push(returnTo);
        router.refresh();
        return;
      }

      const result = await authClient.signIn.email({
        email,
        password,
        callbackURL: returnTo,
      });
      if (result.error) {
        setError(localizeAuthError(result.error, mode, copy));
        setPending(false);
        return;
      }
      const redirecting = Boolean(result.data && "redirect" in result.data && result.data.redirect);
      if (!redirecting) {
        router.push(returnTo);
        router.refresh();
      }
    } catch (caught) {
      setError(localizeAuthError(caught, mode, copy));
      setPending(false);
    }
  }

  const submitLabel = pending ? copy.authPleaseWait : signUp ? copy.authSignUpAction : copy.authSignInAction;

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate={false} aria-busy={pending}>
      {signUp ? (
        <Field
          className={styles.control}
          label={copy.authNameLabel}
          name="name"
          type="text"
          autoComplete="name"
          required
        />
      ) : null}
      <Field className={styles.control} label={copy.authEmailLabel} name="email" type="email" autoComplete="email" required />
      <div className={styles.passwordField}>
        <label className={styles.passwordLabel} htmlFor={passwordId}>
          {copy.authPasswordLabel}
        </label>
        {signUp ? (
          <span id={hintId} className={styles.passwordHint}>
            {copy.authPasswordHint}
          </span>
        ) : null}
        <div className={styles.passwordWrap}>
          <input
            id={passwordId}
            className={`${styles.control} ${styles.passwordInput}`}
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete={signUp ? "new-password" : "current-password"}
            minLength={8}
            required
            aria-describedby={hintId}
          />
          <button
            type="button"
            className={styles.passwordToggle}
            aria-label={showPassword ? copy.authHidePassword : copy.authShowPassword}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((value) => !value)}
          >
            {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </button>
        </div>
        {signUp ? null : (
          <p className={styles.forgot}>
            <Link href="/auth/reset-password">{copy.authForgotLink}</Link>
          </p>
        )}
      </div>
      {error ? (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      ) : null}
      <Button className={styles.submit} type="submit" variant="primary" fullWidth disabled={pending}>
        {submitLabel}
      </Button>
      {signUp ? (
        <p className={styles.legalNote}>
          {copy.authLegalPrefix}{" "}
          <Link href={legalPath("terms", locale)}>{copy.authTermsLink}</Link>{" "}
          {copy.authLegalAnd}{" "}
          <Link href={legalPath("privacy", locale)}>{copy.authPrivacyLink}</Link>.
        </p>
      ) : null}
      {signUp ? (
        <p className={styles.switch}>
          {copy.authHaveAccount} <Link href={authHref("/auth/sign-in", returnTo)}>{copy.authSignInLink}</Link>
        </p>
      ) : (
        <p className={styles.switch}>
          {copy.authNewHere} <Link href={authHref("/auth/sign-up", returnTo)}>{copy.authCreateAccountLink}</Link>
        </p>
      )}
    </form>
  );
}
