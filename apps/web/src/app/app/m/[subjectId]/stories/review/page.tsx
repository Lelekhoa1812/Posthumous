import { ServiceError, readStoryReview } from "@posthumous/services";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { StoryReview } from "@/components/stories/story-review";
import { loadStoryPage } from "@/components/stories/load";
import { StoriesBlocked } from "@/components/stories/stories-blocked";
import pageStyles from "@/components/app/page.module.css";
import styles from "@/components/stories/stories.module.css";
import { requireActor } from "@/lib/auth/server";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { storiesCopy } from "@/lib/i18n/stories";

export const instant = false;

export default async function ReviewStoriesPage({ params }: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await params;
  const { memorial, access } = await loadStoryPage(subjectId, "review");
  const actor = await requireActor();
  const copy = storiesCopy(readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value));
  let desk;
  try {
    desk = await readStoryReview({ accountId: actor.accountId }, subjectId);
  } catch (err) {
    if (err instanceof ServiceError && err.code === "not_found") notFound();
    if (err instanceof ServiceError && err.code === "forbidden") {
      return <StoriesBlocked subjectId={subjectId} memorialName={memorial.displayName} copy={copy} />;
    }
    throw err;
  }
  return (
    <div className={`${pageStyles.page} ${styles.shell}`}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.reviewTitle}</h1>
          <p className={pageStyles.lead}>{copy.reviewLead}</p>
        </div>
      </header>
      <StoryReview subjectId={subjectId} desk={desk} canPublish={access.publish} />
    </div>
  );
}
