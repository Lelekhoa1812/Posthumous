"use client";

import { useSyncExternalStore } from "react";
import { PosthumousMark } from "@/components/brand/posthumous-mark";
import pageStyles from "@/components/app/page.module.css";
import { ButtonLink } from "@/components/ui/button";
import { LOCALE_COOKIE, readLocaleCookie, type AppLocale } from "@/lib/i18n/locale";
import { navMessages } from "@/lib/i18n/messages";

function emptySubscribe(): () => void {
  return () => {};
}

function readClientLocale(): AppLocale {
  if (typeof document === "undefined") return "en-AU";
  const prefix = `${LOCALE_COOKIE}=`;
  const part = document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix));
  const raw = part ? decodeURIComponent(part.slice(prefix.length)) : undefined;
  return readLocaleCookie(raw);
}

export default function RootNotFound() {
  const locale = useSyncExternalStore(emptySubscribe, readClientLocale, (): AppLocale => "en-AU");
  const t = navMessages(locale);

  return (
    <main
      id="not-found-main"
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        padding: "clamp(1.5rem, 5vw, 3rem)",
        background: "var(--ph-paper)",
        color: "var(--ph-ink)",
      }}
    >
      <section className={`${pageStyles.panel} ${pageStyles.narrow}`} aria-labelledby="not-found-title">
        <div style={{ display: "inline-flex", alignItems: "center", gap: "var(--ph-space-3)" }}>
          <PosthumousMark size={30} title="Posthumous" />
          <span style={{ fontFamily: "var(--ph-font-display)", fontSize: "1.25rem" }}>Posthumous</span>
        </div>
        <h1 id="not-found-title" className={pageStyles.title}>
          {t.notFoundTitle}
        </h1>
        <p className={pageStyles.lead}>{t.notFoundBody}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--ph-space-3)", marginTop: "var(--ph-space-2)" }}>
          <ButtonLink href={locale === "vi-VN" ? "/vi" : "/"}>{t.notFoundHomeAction}</ButtonLink>
          <ButtonLink href="/app" variant="secondary" prefetch={false}>
            {t.notFoundAppAction}
          </ButtonLink>
        </div>
      </section>
    </main>
  );
}
