"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LocaleSwitch } from "@/components/locale/locale-switch";
import { useLocale } from "@/components/locale/locale-provider";
import { SignOutButton } from "@/app/app/sign-out-button";
import styles from "./app-shell.module.css";

const ROUTES = [
  { href: "/app/enrollment", key: "enrollment" as const },
  { href: "/app/capture", key: "capture" as const },
  { href: "/app/archive", key: "archive" as const },
  { href: "/app/review", key: "review" as const },
  { href: "/app/persona", key: "persona" as const },
  { href: "/app/executor", key: "executor" as const },
  { href: "/app/memorial", key: "memorial" as const },
  { href: "/app/admin", key: "admin" as const },
];

export function AppShell({ children, email }: { children: ReactNode; email?: string }) {
  const pathname = usePathname();
  const { messages } = useLocale();

  return (
    <div className={styles.shell}>
      <aside className={styles.rail} aria-label="Application navigation">
        <div className={styles.brand}>
          <div className={styles.mark} aria-hidden="true">
            P
          </div>
          <div>
            <div className={styles.brandName}>Posthumous</div>
            <div className={styles.brandTag}>{messages.appTag}</div>
          </div>
        </div>

        <div>
          <p className={styles.sectionLabel}>{messages.workspace}</p>
          <select className={styles.select} disabled aria-label={messages.workspace} defaultValue="">
            <option value="">{messages.noWorkspaces}</option>
          </select>
          <p className={styles.emptyHint}>{messages.chooseWorkspace}</p>
        </div>

        <div>
          <p className={styles.sectionLabel}>{messages.subject}</p>
          <select className={styles.select} disabled aria-label={messages.subject} defaultValue="">
            <option value="">{messages.noSubjects}</option>
          </select>
          <p className={styles.emptyHint}>{messages.chooseSubject}</p>
        </div>

        <nav aria-label="Workspace areas">
          <ul className={styles.nav}>
            {ROUTES.map((route) => (
              <li key={route.href}>
                <Link href={route.href} data-active={pathname === route.href ? "true" : undefined}>
                  {messages[route.key]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className={styles.main}>
        <header className={styles.top}>
          <div className={styles.accountMenu}>
            <LocaleSwitch />
            {email ? (
              <span className={styles.emptyHint}>
                {messages.account}: <strong>{email}</strong>
              </span>
            ) : null}
            <SignOutButton label={messages.signOut} />
          </div>
        </header>
        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}