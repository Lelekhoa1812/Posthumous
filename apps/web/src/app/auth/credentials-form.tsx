"use client";

import { authClient } from "@/lib/auth/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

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
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate={false}>
      {signUp ? (
        <label className="flex flex-col gap-1 text-sm" htmlFor="name">
          Name
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="name"
            required
            className="h-11 rounded-md border border-black/15 bg-transparent px-3 text-base"
          />
        </label>
      ) : null}
      <label className="flex flex-col gap-1 text-sm" htmlFor="email">
        Email
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className="h-11 rounded-md border border-black/15 bg-transparent px-3 text-base"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm" htmlFor="password">
        Password
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={signUp ? "new-password" : "current-password"}
          minLength={8}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "auth-error" : undefined}
          className="h-11 rounded-md border border-black/15 bg-transparent px-3 text-base"
        />
      </label>
      {error ? (
        <p id="auth-error" role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="h-11 rounded-md bg-foreground px-4 text-background disabled:opacity-60"
      >
        {pending ? "Please wait." : signUp ? "Create account" : "Sign in"}
      </button>
      {signUp ? (
        <p className="text-sm">
          <Link href="/auth/sign-in" className="underline">
            Sign in
          </Link>
        </p>
      ) : (
        <p className="text-sm">
          <Link href="/auth/sign-up" className="underline">
            Create an account
          </Link>
        </p>
      )}
    </form>
  );
}
