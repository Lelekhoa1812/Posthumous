import { ServiceError, listMemorialJobs, listReports } from "@posthumous/services";
import { requireActor } from "@/lib/auth/server";
import { loadMemorial } from "@/lib/memorial-data";
import { serverCopy } from "@/lib/i18n/server";
import { safetyCopy } from "@/lib/i18n/safety";
import { ReportConcernForm } from "@/components/safety/report-concern-form";
import { CloseReportButton } from "@/components/safety/close-report-button";
import pageStyles from "@/components/app/page.module.css";

export const instant = false;

/** Stewards see reports, freeze state and job metadata. Every member can report a concern. Forbidden lists show a note, not an error. */
export default async function MemorialSafetyPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const actor = await requireActor();
  const memorial = await loadMemorial(subjectId);
  const { locale } = await serverCopy();
  const copy = safetyCopy(locale);
  const when = (iso: string) => new Date(iso).toLocaleString(locale === "vi-VN" ? "vi-VN" : "en-AU");

  const [reports, jobs] = await Promise.all([
    listReports({ accountId: actor.accountId }, { subjectId, limit: 50 }).catch((err: unknown) => {
      if (err instanceof ServiceError && err.code === "forbidden") return null;
      throw err;
    }),
    listMemorialJobs({ accountId: actor.accountId }, { subjectId, limit: 50 }).catch((err: unknown) => {
      if (err instanceof ServiceError && err.code === "forbidden") return null;
      throw err;
    }),
  ]);

  return (
    <main className={pageStyles.narrow}>
      <header className={pageStyles.head}>
        <h1 className={pageStyles.title}>{copy.title}</h1>
        <p className={pageStyles.lead}>{copy.lead}</p>
      </header>

      <section aria-labelledby="freeze-title" className={pageStyles.panel}>
        <h2 id="freeze-title" className={pageStyles.sectionTitle}>
          {copy.freezeTitle}
        </h2>
        <p>{memorial.lifecycleState === "FROZEN" ? copy.freezeFrozen : copy.freezeActive}</p>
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
          <ul>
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
          <table>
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
                  <td>{j.type}</td>
                  <td>{j.state}</td>
                  <td>{j.attempts}</td>
                  <td>
                    <time dateTime={j.updatedAt}>{when(j.updatedAt)}</time>
                  </td>
                  <td>{j.errorCode ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className={pageStyles.panel}>
        <ReportConcernForm subjectId={subjectId} copy={copy} />
      </section>
    </main>
  );
}
