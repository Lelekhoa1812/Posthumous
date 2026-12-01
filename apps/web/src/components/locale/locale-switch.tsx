"use client";

import { useLocale } from "./locale-provider";
import type { AppLocale } from "@/lib/i18n/locale";
import styles from "./locale-switch.module.css";

const OPTIONS: { value: AppLocale; short: string; lang: string }[] = [
  { value: "en-AU", short: "EN", lang: "en" },
  { value: "vi-VN", short: "VI", lang: "vi" },
];

export function LocaleSwitch() {
  const { locale, setLocale, messages } = useLocale();

  return (
    <div className={styles.pill} role="group" aria-label={messages.language}>
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.lang}
          className={styles.option}
          aria-pressed={locale === o.value}
          aria-label={`${o.short}, ${o.value === "en-AU" ? messages.english : messages.vietnamese}`}
          onClick={() => setLocale(o.value)}
        >
          {o.short}
        </button>
      ))}
    </div>
  );
}
