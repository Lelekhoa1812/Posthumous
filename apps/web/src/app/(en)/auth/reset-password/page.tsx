import { cookies } from "next/headers";
import { connection } from "next/server";
import { authMessages } from "@/lib/i18n/messages";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { AuthFrame } from "../auth-frame";
import { ResetForm } from "./reset-form";
import styles from "../auth.module.css";

export const instant = false;

export async function generateMetadata() {
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  return { title: authMessages(locale).authResetMeta };
}

export default async function ResetPasswordPage() {
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const copy = authMessages(locale);
  await connection();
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
          {copy.authResetTitle}
        </h1>
        <p className={styles.lead}>{copy.authResetLead}</p>
      </header>
      <ResetForm copy={copy} />
    </AuthFrame>
  );
}
