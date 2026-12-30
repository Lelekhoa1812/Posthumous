import { listMemorials } from "@posthumous/services";
import { ToastProvider } from "@/components/ui/toast";
import { AppShell } from "@/components/app/app-shell";
import { RootDocument, rootMetadata, rootViewport } from "@/components/landing/root-document";
import { LocaleProvider } from "@/components/locale/locale-provider";
import { htmlLang, LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { requireActor } from "@/lib/auth/server";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

export { rootMetadata as metadata, rootViewport as viewport };

export const instant = false;

/** Root layout of the signed-in app. The server HTML carries the language from the locale cookie. */
export default async function SignedInAppLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const locale = readLocaleCookie(cookieStore.get(LOCALE_COOKIE)?.value);
  const actor = await requireActor();
  const { items: memorials } = await listMemorials({ accountId: actor.accountId });

  return (
    <RootDocument lang={htmlLang(locale)}>
      <LocaleProvider initialLocale={locale}>
        <ToastProvider>
          <AppShell
            memorials={memorials.map((m) => ({
              subjectId: m.subjectId,
              displayName: m.displayName,
              deceased: m.deceasedAttested,
              canManage: m.canManage,
              canFiles: m.roles.some((role) => ["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER", "CONTRIBUTOR"].includes(role)),
            }))}
          >
            {children}
          </AppShell>
        </ToastProvider>
      </LocaleProvider>
    </RootDocument>
  );
}
