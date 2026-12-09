import { getStoryDesk } from "@posthumous/services";
import { cookies } from "next/headers";
import { StoryPublish } from "@/components/stories/story-publish";
import { loadStoryPage, readOrBlocked } from "@/components/stories/load";
import { StoriesBlocked } from "@/components/stories/stories-blocked";
import pageStyles from "@/components/app/page.module.css";
import styles from "@/components/stories/stories.module.css";
import { requireActor } from "@/lib/auth/server";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { storiesCopy } from "@/lib/i18n/stories";

export const instant = false;

export default async function PublishStoriesPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const { memorial } = await loadStoryPage(subjectId, "publish");
  const actor = await requireActor();
  const desk = await readOrBlocked(() => getStoryDesk({ accountId: actor.accountId }, subjectId));
  const copy = storiesCopy(readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value));
  if (!desk) return <StoriesBlocked subjectId={subjectId} memorialName={memorial.displayName} copy={copy} />;
  return (
    <div className={`${pageStyles.page} ${styles.shell}`}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.publishTitle}</h1>
          <p className={pageStyles.lead}>{copy.publishLead}</p>
        </div>
      </header>
      <StoryPublish subjectId={subjectId} kept={desk.counts.kept} shared={desk.shared} privateFacts={desk.privateFacts} />
    </div>
  );
}
