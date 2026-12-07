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
  return { title: authMessages(locale).authSignUpMeta };
}

export default async function SignUpPage({ searchParams }: PageProps<"/auth/sign-up">) {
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
          {copy.authSignUpSentenceBefore} <em>{copy.authSignUpSentenceEm}</em>
        </>
      }
      support={copy.authSignUpSupport}
    >
      <header className={styles.intro}>
        <h1 id="auth-heading" className={styles.heading}>
          {copy.authSignUpTitle}
        </h1>
        <p className={styles.lead}>{copy.authSignUpLead}</p>
      </header>
      <CredentialsForm mode="sign-up" copy={copy} returnTo={returnTo} locale={locale} />
    </AuthFrame>
  );
}