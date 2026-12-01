import { listMemorials } from "@posthumous/services";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { requireActor } from "@/lib/auth/server";
import { serverCopy } from "@/lib/i18n/server";
import { lifecycleLabel, roleLabel, voiceSummary } from "@/lib/memorial-labels";
import styles from "@/components/app/page.module.css";

export const instant = false;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const picked = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return picked.map((p) => p[0]?.toUpperCase() ?? "").join("");
}

export default async function MemorialsHomePage() {
  const actor = await requireActor();
  const { t, locale } = await serverCopy();
  const { items } = await listMemorials({ accountId: actor.accountId });
  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });

  if (items.length === 0) {
    return (
      <div className={styles.page}>
        <header>
          <h1 className={styles.title}>{t.homeTitle}</h1>
          <p className={styles.lead}>{t.homeLead}</p>
        </header>
        <section className={styles.empty} aria-labelledby="empty-title">
          <div className={styles.emptyBody}>
            <h2 id="empty-title" className={styles.sectionTitle}>
              {t.homeEmptyTitle}
            </h2>
            <p className={styles.muted}>{t.homeEmptyBody}</p>
            <div>
              <ButtonLink href="/app/new">
                <Plus size={17} aria-hidden />
                {t.newMemorial}
              </ButtonLink>
            </div>
          </div>
          <div
            className={styles.emptyPhoto}
            role="img"
            aria-label="Elderly hands crocheting white lace"
            style={{ backgroundImage: "url(/assets/img/photo-f187578992-960.jpg)" }}
          />
        </section>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div>
          <h1 className={styles.title}>{t.homeTitle}</h1>
          <p className={styles.lead}>{t.homeLead}</p>
        </div>
        <ButtonLink href="/app/new">
          <Plus size={17} aria-hidden />
          {t.newMemorial}
        </ButtonLink>
      </header>

      <ul className={styles.grid} style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {items.map((m) => {
          const life = lifecycleLabel(t, m.lifecycleState);
          const voice = voiceSummary(t, m.voiceState);
          return (
            <li key={m.subjectId}>
              <Link href={`/app/m/${m.subjectId}`} className={styles.memorialCard}>
                <div className={styles.cardTop}>
                  <span className={styles.monogram} data-deceased={m.deceasedAttested ? "true" : undefined} aria-hidden>
                    {initials(m.displayName)}
                  </span>
                  <StatusPill tone={life.tone}>{life.label}</StatusPill>
                </div>
                <div>
                  <p className={styles.eyebrow}>
                    {m.deceasedAttested ? t.kindDeceased : t.kindSelf} · {roleLabel(t, m.role)}
                  </p>
                  <h2 className={styles.cardName}>{m.displayName}</h2>
                </div>
                <div className={styles.cardMeta}>
                  <StatusPill tone={voice.tone}>{voice.label}</StatusPill>
                  <span className={styles.muted}>
                    {t.created} {dateFormat.format(new Date(m.createdAt))}
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
        <li>
          <Link href="/app/new" className={styles.newCard}>
            <Plus size={22} aria-hidden />
            {t.newMemorial}
          </Link>
        </li>
      </ul>
    </div>
  );
}
