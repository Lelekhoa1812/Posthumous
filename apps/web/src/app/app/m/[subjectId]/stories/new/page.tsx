import { getStoryDesk } from "@posthumous/services";
import { cookies } from "next/headers";
import { StoryComposer } from "@/components/stories/story-composer";
import { loadStoryPage, readOrBlocked } from "@/components/stories/load";
import { StoriesBlocked } from "@/components/stories/stories-blocked";
import pageStyles from "@/components/app/page.module.css";
import styles from "@/components/stories/stories.module.css";
import { ButtonLink } from "@/components/ui/button";
import { requireActor } from "@/lib/auth/server";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { storiesCopy } from "@/lib/i18n/stories";

export const instant = false;

export default async function NewStoryPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const { memorial } = await loadStoryPage(subjectId, "add");
  const actor = await requireActor();
  const desk = await readOrBlocked(() => getStoryDesk({ accountId: actor.accountId }, subjectId));
  const copy = storiesCopy(readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value));
  if (!desk) return <StoriesBlocked subjectId={subjectId} memorialName={memorial.displayName} copy={copy} />;
  const language = memorial.locale === "vi" ? "vi" : "en";
  return (
    <div className={`${pageStyles.page} ${styles.shell}`}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.newTitle}</h1>
          <p className={pageStyles.lead}>{copy.newLead}</p>
        </div>
      </header>
      <StoryComposer subjectId={subjectId} desk={desk} defaultLanguage={language} />
      <ButtonLink href={`/app/m/${subjectId}/stories`} variant="ghost">
        {copy.backToStories}
      </ButtonLink>
    </div>
  );
}
