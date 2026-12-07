import { cookies } from "next/headers";
import { connection } from "next/server";
import { authMessages } from "@/lib/i18n/messages";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { safeReturnPath } from "@/lib/auth/return-path";
import { AuthFrame } from "../auth-frame";
import { CredentialsForm } from "../credentials-form";
import styles from "../auth.module.css";

export const instant = false;

export async function generateMetadata() {
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  return { title: authMessages(locale).authSignInMeta };
}

export default async function SignInPage({ searchParams }: PageProps<"/auth/sign-in">) {
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const copy = authMessages(locale);
  await connection();
  const returnTo = safeReturnPath((await searchParams).redirect);
  return (
    <AuthFrame
      locale={locale}
      copy={copy}
      sentence={
        <>
          {copy.authSignInSentenceBefore} <em>{copy.authSignInSentenceEm}</em>
        </>
      }
      support={copy.authSignInSupport}
    >
      <header className={styles.intro}>
        <h1 id="auth-heading" className={styles.heading}>
          {copy.authSignInTitle}
        </h1>
        <p className={styles.lead}>{copy.authSignInLead}</p>
      </header>
      <CredentialsForm mode="sign-in" copy={copy} returnTo={returnTo} locale={locale} />
    </AuthFrame>
  );
}