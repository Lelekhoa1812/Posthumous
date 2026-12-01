"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useTransition } from "react";
import { LOCALE_COOKIE, type AppLocale } from "@/lib/i18n/locale";

const OPTIONS: { value: AppLocale; label: string; name: string }[] = [
  { value: "en-AU", label: "EN", name: "English" },
  { value: "vi-VN", label: "VI", name: "Tiếng Việt" },
];

function persistLocale(next: AppLocale) {
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(next)};path=/;max-age=31536000;samesite=lax`;
  document.documentElement.lang = next;
}

export function LandingLocale({ locale }: { locale: AppLocale }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  function choose(next: AppLocale) {
    if (next === locale) return;
    persistLocale(next);
    start(() => router.refresh());
  }

  return (
    <div className="lp-locale" role="group" aria-label="Language" data-pending={pending || undefined}>
      {OPTIONS.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === locale} title={o.name} onClick={() => choose(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
