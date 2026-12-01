import { listMemorials } from "@posthumous/services";
import { ToastProvider } from "@/components/ui/toast";
import { AppShell } from "@/components/app/app-shell";
import { LocaleProvider } from "@/components/locale/locale-provider";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import { requireActor } from "@/lib/auth/server";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

export const instant = false;

export default async function SignedInAppLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const locale = readLocaleCookie(cookieStore.get(LOCALE_COOKIE)?.value);
  const actor = await requireActor();
  const { items: memorials } = await listMemorials({ accountId: actor.accountId });

  return (
    <LocaleProvider initialLocale={locale}>
      <ToastProvider>
        <AppShell
          memorials={memorials.map((m) => ({
            subjectId: m.subjectId,
            displayName: m.displayName,
            deceased: m.deceasedAttested,
            canManage: m.canManage,
          }))}
        >
          {children}
        </AppShell>
      </ToastProvider>
    </LocaleProvider>
  );
}
