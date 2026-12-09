import pageStyles from "@/components/app/page.module.css";
import { EmptyState } from "@/components/ui/empty-state";
import type { StoriesCopy } from "@/lib/i18n/stories";

/** Shown in place of a stories page when policy refuses the read, so the family sees why and where to go next. */
export function StoriesBlocked({ subjectId, memorialName, copy }: { subjectId: string; memorialName: string; copy: StoriesCopy }) {
  return (
    <div className={`${pageStyles.page} ${pageStyles.narrow}`}>
      <header>
        <p className={pageStyles.eyebrow}>{memorialName}</p>
      </header>
      <section className={pageStyles.panel} role="status" aria-labelledby="stories-blocked-title">
        <EmptyState title={copy.blockedTitle} body={copy.blockedBody} actionHref={`/app/m/${subjectId}`} actionLabel={copy.backToMemorial} />
      </section>
    </div>
  );
}
