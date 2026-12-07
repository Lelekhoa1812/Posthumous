"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { htmlLang, LOCALE_COOKIE, type AppLocale } from "@/lib/i18n/locale";
import type { AuthMessages } from "@/lib/i18n/messages";
import styles from "./auth.module.css";

const OPTIONS: { value: AppLocale; label: string; lang: string }[] = [
  { value: "en-AU", label: "EN", lang: "en" },
  { value: "vi-VN", label: "VI", lang: "vi" },
];

function persistLocale(next: AppLocale) {
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(next)};path=/;max-age=31536000;samesite=lax`;
  document.documentElement.lang = htmlLang(next);
}

export function AuthLocaleSwitch({
  locale,
  copy,
}: {
  locale: AppLocale;
  copy: Pick<AuthMessages, "language" | "english" | "vietnamese">;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    document.documentElement.lang = htmlLang(locale);
  }, [locale]);

  function choose(next: AppLocale) {
    if (next === locale) return;
    persistLocale(next);
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <div
      className={styles.locale}
      role="group"
      aria-label={copy.language}
      data-pending={pending ? "true" : undefined}
    >
      {OPTIONS.map((o) => {
        const name = o.value === "en-AU" ? copy.english : copy.vietnamese;
        return (
          <button
            key={o.value}
            type="button"
            lang={o.lang}
            className={styles.localeOption}
            aria-pressed={o.value === locale}
            aria-label={`${o.label}, ${name}`}
            title={name}
            onClick={() => choose(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
