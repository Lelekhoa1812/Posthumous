import { cookies } from "next/headers";
import { LOCALE_COOKIE, readLocaleCookie, type AppLocale } from "./locale";
import { navMessages, type NavMessages } from "./messages";

export async function serverCopy(): Promise<{ locale: AppLocale; t: NavMessages }> {
  const locale = readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  return { locale, t: navMessages(locale) };
}
