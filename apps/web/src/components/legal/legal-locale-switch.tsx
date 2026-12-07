"use client";

import Link from "next/link";
import { useEffect } from "react";
import { htmlLang, LOCALE_COOKIE, type AppLocale } from "@/lib/i18n/locale";
import { legalPath, type LegalDoc } from "@/lib/i18n/legal";
import styles from "./legal.module.css";

const OPTIONS: readonly { value: AppLocale; label: string; lang: string; title: string }[] = [
  { value: "en-AU", label: "EN", lang: "en", title: "English (AU)" },
  { value: "vi-VN", label: "VI", lang: "vi", title: "Tiếng Việt" },
];

function persistLocale(next: AppLocale) {
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(next)};path=/;max-age=31536000;samesite=lax`;
  document.documentElement.lang = htmlLang(next);
}

export function LegalLocaleSwitch({
  doc,
  locale,
  label,
}: {
  doc: LegalDoc;
  locale: AppLocale;
  label: string;
}) {
  useEffect(() => {
    document.documentElement.lang = htmlLang(locale);
  }, [locale]);

  return (
    <nav className={styles.locale} aria-label={label}>
      {OPTIONS.map((opt) => {
        const active = opt.value === locale;
        return (
          <Link
            key={opt.value}
            href={legalPath(doc, opt.value)}
            prefetch={false}
            lang={opt.lang}
            title={opt.title}
            aria-label={`${opt.label}, ${opt.title}`}
            aria-current={active ? "page" : undefined}
            className={active ? `${styles.localeLink} ${styles.localeActive}` : styles.localeLink}
            onClick={() => persistLocale(opt.value)}
          >
            {opt.label}
          </Link>
        );
      })}
    </nav>
  );
}
