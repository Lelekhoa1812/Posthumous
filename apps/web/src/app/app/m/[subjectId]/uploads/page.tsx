import { ServiceError, listUploads } from "@posthumous/services";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import pageStyles from "@/components/app/page.module.css";
import { loadStoryPage } from "@/components/stories/load";
import { ButtonLink } from "@/components/ui/button";
import { FileList } from "@/components/uploads/file-list";
import { requireActor } from "@/lib/auth/server";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { uploadsCopy } from "@/lib/i18n/uploads";

export const instant = false;

/** Uploaded files. Reviewers see all of them; a contributor sees their own. The service repeats the check. */
export default async function FilesPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const { memorial } = await loadStoryPage(subjectId, "enter");
  const actor = await requireActor();
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const copy = uploadsCopy(locale);

  let view;
  try {
    view = await listUploads({ accountId: actor.accountId }, subjectId);
  } catch (err) {
    if (err instanceof ServiceError && (err.code === "not_found" || err.code === "forbidden")) notFound();
    throw err;
  }
  const canAdd = memorial.roles.some((role) => ["OWNER", "SUBJECT", "EXECUTOR", "CONTRIBUTOR"].includes(role));

  return (
    <div className={pageStyles.page} lang={locale === "vi-VN" ? "vi" : "en"}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.filesTitle}</h1>
          <p className={pageStyles.lead}>{copy.filesLead}</p>
        </div>
        {canAdd ? <ButtonLink href={`/app/m/${subjectId}/uploads/new`}>{copy.addFile}</ButtonLink> : null}
      </header>
      <FileList subjectId={subjectId} view={view} locale={locale} />
    </div>
  );
}
