import type { JobMetadata } from "@posthumous/contracts";
import type { ReportListItem } from "@posthumous/services";
import pageStyles from "@/components/app/page.module.css";
import type { AppLocale } from "@/lib/i18n/locale";
import type { SafetyMessages } from "@/lib/i18n/safety";
import { CloseReportButton } from "./close-report-button";
import { ReportConcernForm } from "./report-concern-form";
import styles from "./safety.module.css";

type Props = {
  subjectId: string;
  locale: AppLocale;
  copy: SafetyMessages;
  frozen: boolean;
  /** Null when the viewer may not see reports or jobs. */
  reports: ReportListItem[] | null;
  jobs: JobMetadata[] | null;
};

export function SafetyView({ subjectId, locale, copy, frozen, reports, jobs }: Props) {
  const when = (iso: string) => new Date(iso).toLocaleString(locale === "vi-VN" ? "vi-VN" : "en-AU");
  return (
    <div className={`${pageStyles.page} ${pageStyles.narrow}`}>
      <header className={pageStyles.head}>
        <div>
          <h1 className={pageStyles.title}>{copy.title}</h1>
          <p className={pageStyles.lead}>{copy.lead}</p>
        </div>
      </header>

      <section aria-labelledby="freeze-title" className={pageStyles.panel}>
        <h2 id="freeze-title" className={pageStyles.sectionTitle}>
          {copy.freezeTitle}
        </h2>
        <p>{frozen ? copy.freezeFrozen : copy.freezeActive}</p>
      </section>

      <section aria-labelledby="reports-title" className={pageStyles.panel}>
        <h2 id="reports-title" className={pageStyles.sectionTitle}>
          {copy.reportsTitle}
        </h2>
        {reports === null ? (
          <p className={pageStyles.muted}>{copy.reportsOnlyStewards}</p>
        ) : reports.length === 0 ? (
          <p className={pageStyles.muted}>{copy.reportsEmpty}</p>
        ) : (
          <ul className={styles.reports}>
            {reports.map((r) => (
              <li key={r.id}>
                <strong>{copy.categories[r.category as keyof typeof copy.categories] ?? r.category}</strong>{" "}
                <span>{r.state === "RESOLVED" ? copy.reportsClosed : copy.reportsOpen}</span> <time dateTime={r.createdAt}>{when(r.createdAt)}</time>
                {r.note ? <p>{r.note}</p> : null}
                {r.state !== "RESOLVED" ? (
                  <CloseReportButton reportId={r.id} label={copy.reportClose} failedLabel={copy.reportCloseFailed} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="jobs-title" className={pageStyles.panel}>
        <h2 id="jobs-title" className={pageStyles.sectionTitle}>
          {copy.jobsTitle}
        </h2>
        {jobs === null ? (
          <p className={pageStyles.muted}>{copy.jobsOnlyStewards}</p>
        ) : jobs.length === 0 ? (
          <p className={pageStyles.muted}>{copy.jobsEmpty}</p>
        ) : (
          <table className={styles.jobs}>
            <thead>
              <tr>
                <th scope="col">{copy.jobsType}</th>
                <th scope="col">{copy.jobsState}</th>
                <th scope="col">{copy.jobsAttempts}</th>
                <th scope="col">{copy.jobsUpdated}</th>
                <th scope="col">{copy.jobsError}</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td data-label={copy.jobsType}>{j.type}</td>
                  <td data-label={copy.jobsState}>{copy.jobStates[j.state] ?? j.state}</td>
                  <td data-label={copy.jobsAttempts}>{j.attempts}</td>
                  <td data-label={copy.jobsUpdated}>
                    <time dateTime={j.updatedAt}>{when(j.updatedAt)}</time>
                  </td>
                  <td data-label={copy.jobsError}>{j.errorCode ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className={pageStyles.panel}>
        <ReportConcernForm subjectId={subjectId} copy={copy} />
      </section>
    </div>
  );
}
