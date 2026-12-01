import { listMemorials } from "@posthumous/services";
import Image from "next/image";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Monogram } from "@/components/app/monogram";
import { requireActor } from "@/lib/auth/server";
import { serverCopy } from "@/lib/i18n/server";
import { memorialStatus } from "@/lib/memorial-labels";
import styles from "@/components/app/page.module.css";

export const instant = false;

export default async function MemorialsHomePage() {
  const actor = await requireActor();
  const { t } = await serverCopy();
  const { items } = await listMemorials({ accountId: actor.accountId });

  if (items.length === 0) {
    return (
      <div className={styles.page}>
        <section className={styles.empty} aria-labelledby="empty-title">
          <div className={styles.emptyBody}>
            <h1 id="empty-title" className={styles.emptyTitle}>
              {t.homeEmptyTitle}
            </h1>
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
          const status = m.canManage ? memorialStatus(t, m) : null;
          return (
            <li key={m.subjectId}>
              <Link href={`/app/m/${m.subjectId}`} className={styles.memorialCard}>
                <div className={styles.cardSky}>
                  <Monogram name={m.displayName} deceased={m.deceasedAttested} />
                  <p className={styles.cardKicker}>{m.deceasedAttested ? t.kindDeceased : t.kindSelf}</p>
                  <h2 className={styles.cardName}>{m.displayName}</h2>
                </div>
                <div className={styles.cardBody}>
                  <p className={styles.status} data-tone={status?.tone}>
                    {status ? status.text : t.roleListener}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
