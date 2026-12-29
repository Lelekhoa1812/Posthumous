import { ServiceError, listMemorialJobs, listReports } from "@posthumous/services";
import { requireActor } from "@/lib/auth/server";
import { loadMemorial } from "@/lib/memorial-data";
import { serverCopy } from "@/lib/i18n/server";
import { safetyCopy } from "@/lib/i18n/safety";
import { SafetyView } from "@/components/safety/safety-view";

export const instant = false;

/** Stewards see reports, freeze state and job metadata. Every member can report a concern. Forbidden lists show a note, not an error. */
export default async function MemorialSafetyPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const actor = await requireActor();
  const memorial = await loadMemorial(subjectId);
  const { locale } = await serverCopy();
  const copy = safetyCopy(locale);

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
    <SafetyView
      subjectId={subjectId}
      locale={locale}
      copy={copy}
      frozen={memorial.lifecycleState === "FROZEN"}
      reports={reports}
      jobs={jobs}
    />
  );
}
