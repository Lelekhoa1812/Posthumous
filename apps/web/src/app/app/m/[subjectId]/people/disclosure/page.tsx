import { LISTENER_DISCLOSURE_VERSION } from "@posthumous/contracts";
import { ListenerDisclosureForm } from "@/components/people/listener-disclosure-form";
import { loadMemorial } from "@/lib/memorial-data";
import { readLocaleCookie, LOCALE_COOKIE } from "@/lib/i18n/locale";
import { peopleMessages } from "@/lib/i18n/people";
import pageStyles from "@/components/app/page.module.css";
import { cookies } from "next/headers";

export const instant = false;

export default async function ListenerDisclosurePage({ params }: PageProps<"/app/m/[subjectId]/people/disclosure">) {
  const { subjectId } = await params;
  const memorial = await loadMemorial(subjectId);
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const copy = peopleMessages(locale);

  return (
    <div className={`${pageStyles.page} ${pageStyles.narrow}`}>
      <ListenerDisclosureForm
        subjectId={subjectId}
        copy={copy}
        memorialHref={`/app/m/${subjectId}`}
        disclosureVersion={LISTENER_DISCLOSURE_VERSION}
      />
    </div>
  );
}