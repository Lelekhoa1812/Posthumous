import type { ExportView } from "@posthumous/contracts";
import { ServiceError, listExports } from "@posthumous/services";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import pageStyles from "@/components/app/page.module.css";
import { ErasurePanel } from "@/components/exports/erasure-panel";
import { ExportStudio } from "@/components/exports/export-studio";
import { UsageSummary } from "@/components/exports/usage-summary";
import { requireActor } from "@/lib/auth/server";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { loadMemorial } from "@/lib/memorial-data";

export const instant = false;

export default async function ExportsPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const memorial = await loadMemorial(subjectId);
  if (!memorial.canManage) notFound();

  const actor = await requireActor();
  let initialExports: ExportView[] = [];
  let initialError: string | null = null;
  try {
    initialExports = await listExports({ accountId: actor.accountId }, subjectId);
  } catch (err) {
    if (err instanceof ServiceError && err.code === "not_found") notFound();
    if (err instanceof ServiceError && err.code === "forbidden") {
      initialError = err.message;
    } else {
      throw err;
    }
  }

  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const vi = locale === "vi-VN";

  return (
    <div className={pageStyles.page}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{vi ? "Lưu trữ xuất" : "Export archive"}</h1>
          <p className={pageStyles.lead}>
            {vi
              ? "Tải xuống bản lưu trữ đã xác minh gồm các câu chuyện đã duyệt, nhận định và hồ sơ đồng thuận."
              : "Request and download a verified archive of approved stories, claims, evidence and consent records."}
          </p>
        </div>
      </header>
      <UsageSummary subjectId={subjectId} />
      <ExportStudio subjectId={subjectId} initialExports={initialExports} initialError={initialError} />
      <ErasurePanel subjectId={subjectId} subjectName={memorial.displayName} />
    </div>
  );
}
