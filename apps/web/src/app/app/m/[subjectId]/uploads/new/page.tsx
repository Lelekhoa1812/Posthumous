import { cookies } from "next/headers";
import { loadStoryPage } from "@/components/stories/load";
import pageStyles from "@/components/app/page.module.css";
import { ResumableUpload } from "@/components/uploads/resumable-upload";
import { ButtonLink } from "@/components/ui/button";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { storiesCopy } from "@/lib/i18n/stories";
import { uploadsCopy } from "@/lib/i18n/uploads";

export const instant = false;

export default async function NewUploadPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const { memorial } = await loadStoryPage(subjectId, "add");
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const copy = uploadsCopy(locale);
  const back = storiesCopy(locale).backToStories;
  return (
    <div className={pageStyles.page}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.title}</h1>
          <p className={pageStyles.lead}>{copy.lead}</p>
        </div>
      </header>
      <ResumableUpload subjectId={subjectId} copy={copy} locale={locale === "vi-VN" ? "vi" : "en"} />
      <ButtonLink href={`/app/m/${subjectId}/stories`} variant="ghost">
        {back}
      </ButtonLink>
    </div>
  );
}
