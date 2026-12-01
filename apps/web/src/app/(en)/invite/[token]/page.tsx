import { LISTENER_DISCLOSURE_VERSION } from "@posthumous/contracts";
import { peekInvitation } from "@posthumous/services";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { InviteAccept } from "@/components/people/invite-accept";
import { auth } from "@/lib/auth/server";
import { authMessages } from "@/lib/i18n/messages";
import { readLocaleCookie, LOCALE_COOKIE } from "@/lib/i18n/locale";
import { peopleMessages } from "@/lib/i18n/people";
import { AuthFrame } from "../../auth/auth-frame";

export const instant = false;

export async function generateMetadata() {
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  return { title: peopleMessages(locale).acceptMeta, referrer: "no-referrer" as const };
}

/** Public: signed-out listeners land here from the invite link, outside the signed-in app layout. */
export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  await connection();
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const [preview, session] = await Promise.all([peekInvitation({ token }), auth.getSession()]);
  const copy = peopleMessages(locale);

  return (
    <AuthFrame
      locale={locale}
      copy={authMessages(locale)}
      sentence={
        <>
          {copy.acceptSentenceBefore} <em>{copy.acceptSentenceEm}</em>
        </>
      }
      support={copy.acceptSupport}
    >
      <InviteAccept
        token={token}
        preview={preview}
        copy={copy}
        signedIn={Boolean(session.data?.user?.id)}
        returnPath={`/invite/${token}`}
        disclosureVersion={LISTENER_DISCLOSURE_VERSION}
      />
    </AuthFrame>
  );
}
