"use client";

import pageStyles from "@/components/app/page.module.css";
import { useLocale } from "@/components/locale/locale-provider";

export default function AppLoading() {
  const { messages: t } = useLocale();

  return (
    <div className={`${pageStyles.page} ${pageStyles.narrow}`}>
      <section className={pageStyles.panel} role="status" aria-live="polite">
        <div style={{ display: "flex", alignItems: "center", gap: "var(--ph-space-4)" }}>
          <span className={pageStyles.candle} data-lit="true" aria-hidden="true" style={{ marginTop: 0 }} />
          <p className={pageStyles.muted}>{t.loadingLabel}</p>
        </div>
      </section>
    </div>
  );
}
