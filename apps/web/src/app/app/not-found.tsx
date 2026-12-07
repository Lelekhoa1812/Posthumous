"use client";

import pageStyles from "@/components/app/page.module.css";
import { useLocale } from "@/components/locale/locale-provider";
import { ButtonLink } from "@/components/ui/button";

export default function AppNotFound() {
  const { messages: t } = useLocale();

  return (
    <div className={`${pageStyles.page} ${pageStyles.narrow}`}>
      <section className={pageStyles.panel} aria-labelledby="app-not-found-title">
        <h1 id="app-not-found-title" className={pageStyles.title}>
          {t.notFoundTitle}
        </h1>
        <p className={pageStyles.lead}>{t.notFoundBody}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--ph-space-3)" }}>
          <ButtonLink href="/app">{t.notFoundAppAction}</ButtonLink>
        </div>
      </section>
    </div>
  );
}
