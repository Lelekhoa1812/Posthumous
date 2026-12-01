import { listMemorials } from "@posthumous/services";
import Image from "next/image";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { Monogram } from "@/components/app/monogram";
import { requireActor } from "@/lib/auth/server";
import { serverCopy } from "@/lib/i18n/server";
import { lifecycleLabel, roleLabel, voiceSummary } from "@/lib/memorial-labels";
import styles from "@/components/app/page.module.css";

export const instant = false;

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
            <h2 id="empty-title" className={styles.emptyTitle}>
              {t.homeEmptyTitle}
            </h2>
            <p className={styles.lead}>{t.homeEmptyBody}</p>
            <div>
              <ButtonLink href="/app/new">
                <Plus size={17} aria-hidden />
                {t.newMemorial}
              </ButtonLink>
            </div>
          </div>
          <div className={styles.emptyPhoto}>
            <Image src="/landing/tea.jpg" alt="" fill sizes="(max-width: 760px) 100vw, 40vw" priority />
          </div>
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

      <ul className={styles.grid}>
        {items.map((m) => {
          const life = lifecycleLabel(t, m.lifecycleState);
          const voice = voiceSummary(t, m.voiceState);
          return (
            <li key={m.subjectId}>
              <Link href={`/app/m/${m.subjectId}`} className={styles.memorialCard}>
                <div className={styles.cardSky}>
                  <Monogram name={m.displayName} deceased={m.deceasedAttested} />
                </div>
                <div className={styles.cardBody}>
                  <p className={styles.cardKicker}>
                    {m.deceasedAttested ? t.kindDeceased : t.kindSelf} · {roleLabel(t, m.role)}
                  </p>
                  <h2 className={styles.cardName}>{m.displayName}</h2>
                  <div className={styles.cardMeta}>
                    <StatusPill tone={life.tone}>{life.label}</StatusPill>
                    <StatusPill tone={voice.tone}>{voice.label}</StatusPill>
                  </div>
                  <p className={styles.muted}>
                    {t.created} {dateFormat.format(new Date(m.createdAt))}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
        <li>
          <Link href="/app/new" className={styles.newCard}>
            <span className={styles.newCardIcon}>
              <Plus size={22} aria-hidden />
            </span>
            {t.newMemorial}
          </Link>
        </li>
      </ul>
    </div>
  );
}
