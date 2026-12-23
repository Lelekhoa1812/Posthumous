import { getStoryDesk, keeperSignals } from "@posthumous/services";
import { cookies } from "next/headers";
import { ListenerSignals } from "@/components/stories/listener-signals";
import { StoryList } from "@/components/stories/story-list";
import { loadStoryPage, readOrBlocked } from "@/components/stories/load";
import { StoriesBlocked } from "@/components/stories/stories-blocked";
import pageStyles from "@/components/app/page.module.css";
import styles from "@/components/stories/stories.module.css";
import { requireActor } from "@/lib/auth/server";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { storiesCopy } from "@/lib/i18n/stories";

export const instant = false;

export default async function StoriesPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const { memorial } = await loadStoryPage(subjectId, "enter");
  const actor = await requireActor();
  const desk = await readOrBlocked(() => getStoryDesk({ accountId: actor.accountId }, subjectId));
  const copy = storiesCopy(readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value));
  if (!desk) return <StoriesBlocked subjectId={subjectId} memorialName={memorial.displayName} copy={copy} />;
  // Empty for anyone who does not keep the memorial: the database decides.
  const signals = await keeperSignals({ accountId: actor.accountId }, subjectId);
  return (
    <div className={`${pageStyles.page} ${styles.shell}`}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.listTitle}</h1>
          <p className={pageStyles.lead}>{copy.listLead}</p>
        </div>
      </header>
      <StoryList subjectId={subjectId} desk={desk} />
      <ListenerSignals signals={signals} copy={copy} />
    </div>
  );
}
