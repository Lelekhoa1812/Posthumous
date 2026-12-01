"use client";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { authClient } from "@/lib/auth/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import styles from "./auth.module.css";

type Mode = "sign-in" | "sign-up";

function safeMessage(error: unknown, fallback: string): string {
  const raw =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message
        : fallback;
  if (raw.length > 180 || /:\/\//.test(raw) || /postgres|mongodb|AKIA|Bearer /i.test(raw)) {
    return fallback;
  }
  return raw;
}

export function CredentialsForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signUp = mode === "sign-up";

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
          callbackURL: "/app",
        });
        if (result.error) {
          setError(safeMessage(result.error, "Sign-up failed."));
          setPending(false);
          return;
        }
        router.push("/app");
        router.refresh();
        return;
      }

      const result = await authClient.signIn.email({
        email,
        password,
        callbackURL: "/app",
      });
      if (result.error) {
        setError(safeMessage(result.error, "Sign-in failed."));
        setPending(false);
        return;
      }
      const redirecting = Boolean(result.data && "redirect" in result.data && result.data.redirect);
      if (!redirecting) {
        router.push("/app");
        router.refresh();
      }
    } catch (caught) {
      setError(safeMessage(caught, signUp ? "Sign-up failed." : "Sign-in failed."));
      setPending(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate={false} aria-busy={pending}>
      {signUp ? (
        <Field className={styles.control} label="Your name" name="name" type="text" autoComplete="name" required />
      ) : null}
      <Field className={styles.control} label="Email" name="email" type="email" autoComplete="email" required />
      <Field
        className={styles.control}
        label="Password"
        name="password"
        type="password"
        autoComplete={signUp ? "new-password" : "current-password"}
        minLength={8}
        required
        error={error}
      />
      <Button className={styles.submit} type="submit" variant="primary" fullWidth disabled={pending}>
        {pending ? "Please wait" : signUp ? "Create account" : "Sign in"}
      </Button>
      {signUp ? (
        <p className={styles.switch}>
          Already have an account? <Link href="/auth/sign-in">Sign in</Link>
        </p>
      ) : (
        <p className={styles.switch}>
          New here? <Link href="/auth/sign-up">Create an account</Link>
        </p>
      )}
    </form>
  );
}
