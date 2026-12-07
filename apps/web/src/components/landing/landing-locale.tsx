"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { LOCALE_COOKIE, type AppLocale } from "@/lib/i18n/locale";

const OPTIONS: { value: AppLocale; label: string; name: string }[] = [
  { value: "en-AU", label: "EN", name: "English" },
  { value: "vi-VN", label: "VI", name: "Tiếng Việt" },
];

function persistLocale(next: AppLocale) {
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(next)};path=/;max-age=31536000;samesite=lax`;
}

export function LandingLocale({ locale, label = "Language" }: { locale: AppLocale; label?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();

  function choose(next: AppLocale) {
    if (next === locale) return;
    persistLocale(next);
    const target = next === "vi-VN" ? "/vi" : "/";
    if (pathname !== target) {
      start(() => router.push(target));
      return;
    }
    start(() => router.refresh());
  }

  return (
    <div className="lp-locale" role="group" aria-label={label} data-pending={pending || undefined}>
      {OPTIONS.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === locale} title={o.name} onClick={() => choose(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
