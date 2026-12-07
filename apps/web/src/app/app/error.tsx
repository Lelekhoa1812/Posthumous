"use client";

import pageStyles from "@/components/app/page.module.css";
import { useLocale } from "@/components/locale/locale-provider";
import { Button, ButtonLink } from "@/components/ui/button";

export default function AppError({
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  retry?: () => void;
}) {
  const { messages: t } = useLocale();

  return (
    <div className={`${pageStyles.page} ${pageStyles.narrow}`}>
      <section className={pageStyles.panel} role="alert" aria-labelledby="app-error-title">
        <h1 id="app-error-title" className={pageStyles.title}>
          {t.errorTitle}
        </h1>
        <p className={pageStyles.lead}>{t.errorBody}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--ph-space-3)" }}>
          <Button type="button" onClick={() => (retry ?? reset)()}>
            {t.errorRetry}
          </Button>
          <ButtonLink href="/app" variant="secondary">
            {t.notFoundAppAction}
          </ButtonLink>
        </div>
      </section>
    </div>
  );
}
