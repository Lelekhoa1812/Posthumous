"use client";

import { useLocale } from "./locale-provider";
import type { AppLocale } from "@/lib/i18n/locale";
import styles from "./locale-switch.module.css";

export function LocaleSwitch() {
  const { locale, setLocale, messages } = useLocale();

  function onChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const next = event.target.value as AppLocale;
    setLocale(next);
  }

  return (
    <label className={styles.label}>
      <span className={styles.text}>{messages.language}</span>
      <select
        className={styles.select}
        value={locale}
        onChange={onChange}
        aria-label={messages.language}
      >
        <option value="en-AU">{messages.english}</option>
        <option value="vi-VN">{messages.vietnamese}</option>
      </select>
    </label>
  );
}