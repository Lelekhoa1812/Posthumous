import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { RootDocument, rootMetadata, rootViewport } from "@/components/landing/root-document";
import { htmlLang, LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";

export { rootMetadata as metadata, rootViewport as viewport };

export const instant = false;

export default async function EnglishRootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const locale = readLocaleCookie(cookieStore.get(LOCALE_COOKIE)?.value);
  return <RootDocument lang={htmlLang(locale)}>{children}</RootDocument>;
}
