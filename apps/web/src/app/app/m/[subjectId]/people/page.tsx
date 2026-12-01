import { listPeople } from "@posthumous/services";
import { notFound } from "next/navigation";
import { PeopleStudio } from "@/components/people/people-studio";
import { readLocaleCookie, LOCALE_COOKIE } from "@/lib/i18n/locale";
import { peopleMessages } from "@/lib/i18n/people";
import { loadMemorial } from "@/lib/memorial-data";
import { requireActor } from "@/lib/auth/server";
import pageStyles from "@/components/app/page.module.css";
import { cookies, headers } from "next/headers";

export const instant = false;

export default async function PeoplePage({ params }: PageProps<"/app/m/[subjectId]/people">) {
  const { subjectId } = await params;
  const memorial = await loadMemorial(subjectId);
  if (!memorial.canManage) notFound();

  const actor = await requireActor();
  const people = await listPeople({ accountId: actor.accountId }, { subjectId });
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const copy = peopleMessages(locale);
  const host = (await headers()).get("host") ?? "localhost:3000";
  const proto = host.includes("localhost") ? "http" : "https";

  return (
    <div className={pageStyles.page}>
      <header className={pageStyles.head}>
        <div>
          <p className={pageStyles.eyebrow}>{memorial.displayName}</p>
          <h1 className={pageStyles.title}>{copy.peopleTitle}</h1>
          <p className={pageStyles.lead}>{copy.peopleLead}</p>
        </div>
      </header>
      <PeopleStudio subjectId={subjectId} initial={people} copy={copy} siteOrigin={`${proto}://${host}`} />
    </div>
  );
}