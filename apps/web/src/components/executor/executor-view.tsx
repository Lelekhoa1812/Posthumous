import type { AuthorityCaseView, ExecutorConsoleView, GrantView } from "@posthumous/services";
import { ExecutorActions } from "@/components/executor/executor-actions";
import { ButtonLink } from "@/components/ui/button";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import type { AppLocale } from "@/lib/i18n/locale";
import type { ExecutorMessages } from "@/lib/i18n/executor";
import styles from "./executor.module.css";

function caseTone(status: string): StatusTone {
  if (status === "APPROVED" || status === "RESOLVED") return "ok";
  if (status === "REJECTED") return "danger";
  if (status === "OPEN" || status === "UNDER_REVIEW") return "warn";
  return "neutral";
}

function grantTone(status: string): StatusTone {
  if (status === "ACTIVE") return "ok";
  if (status === "REVOKED") return "danger";
  if (status === "PENDING") return "warn";
  return "neutral";
}

function dateText(locale: AppLocale, iso: string | null): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
}

function CaseList({
  id,
  title,
  empty,
  items,
  copy,
  locale,
}: {
  id: string;
  title: string;
  empty: string;
  items: AuthorityCaseView[];
  copy: ExecutorMessages;
  locale: AppLocale;
}) {
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {items.length === 0 ? (
        <p className={styles.muted}>{empty}</p>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => (
            <li key={item.id} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.itemTitle}>{copy.caseType[item.type] ?? item.type}</span>
                <StatusPill tone={caseTone(item.status)}>{copy.caseStatus[item.status] ?? item.status}</StatusPill>
              </div>
              <p className={styles.muted}>
                {copy.approvals.replace("{count}", String(item.approvalCount)).replace("{required}", String(item.requiredApprovals))}
                {" · "}
                {copy.createdAt} {dateText(locale, item.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GrantList({ grants, copy, locale }: { grants: GrantView[]; copy: ExecutorMessages; locale: AppLocale }) {
  return (
    <section className={styles.section} aria-labelledby="grants-title">
      <h2 id="grants-title" className={styles.sectionTitle}>
        {copy.grantsTitle}
      </h2>
      <p className={styles.muted}>{copy.grantsLead}</p>
      {grants.length === 0 ? (
        <p className={styles.muted}>{copy.grantsEmpty}</p>
      ) : (
        <ul className={styles.list}>
          {grants.map((grant, index) => (
            <li key={`${grant.action}-${grant.validFrom}-${index}`} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.itemTitle}>{copy.grantAction[grant.action] ?? grant.action}</span>
                <StatusPill tone={grantTone(grant.status)}>{copy.grantStatus[grant.status] ?? grant.status}</StatusPill>
              </div>
              <p className={styles.muted}>
                {grant.audienceId ? copy.audienceSet : copy.audienceNone}
              </p>
              <p className={styles.muted}>
                {copy.grantFrom} {dateText(locale, grant.validFrom)} · {copy.grantUntil}{" "}
                {dateText(locale, grant.expiresAt) ?? copy.grantNoEnd}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ExecutorView({
  view,
  copy,
  locale,
}: {
  view: ExecutorConsoleView;
  copy: ExecutorMessages;
  locale: AppLocale;
}) {
  return (
    <>
      <section className={styles.section} aria-labelledby="freeze-title">
        <h2 id="freeze-title" className={styles.sectionTitle}>
          {copy.freezeTitle}
        </h2>
        <p>{view.frozen ? copy.frozen : copy.active}</p>
        <p className={styles.muted}>{copy.freezeLead}</p>
        {view.canFreeze || view.canRestore ? (
          <ExecutorActions subjectId={view.subjectId} frozen={view.frozen} copy={copy} />
        ) : (
          <p className={styles.muted}>{view.frozen ? copy.restoreNotYours : copy.freezeNotYours}</p>
        )}
      </section>

      <CaseList id="cases-title" title={copy.casesTitle} empty={copy.casesEmpty} items={view.cases} copy={copy} locale={locale} />
      <CaseList id="disputes-title" title={copy.disputesTitle} empty={copy.disputesEmpty} items={view.disputes} copy={copy} locale={locale} />
      <GrantList grants={view.grants} copy={copy} locale={locale} />

      <section className={styles.section} aria-labelledby="related-title">
        <h2 id="related-title" className={styles.sectionTitle}>
          {copy.relatedTitle}
        </h2>
        <div className={styles.links}>
          <ButtonLink href={`/app/m/${view.subjectId}/exports`} variant="secondary">
            {copy.linkExports}
          </ButtonLink>
          <ButtonLink href={`/app/m/${view.subjectId}/safety`} variant="secondary">
            {copy.linkSafety}
          </ButtonLink>
          <ButtonLink href={`/app/m/${view.subjectId}/persona`} variant="secondary">
            {copy.linkPersona}
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
