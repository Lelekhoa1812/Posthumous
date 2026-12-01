"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AudioLines, House, Menu, MessageCircle, Plus, ScrollText, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { LocaleSwitch } from "@/components/locale/locale-switch";
import { useLocale } from "@/components/locale/locale-provider";
import { PosthumousMark } from "@/components/brand/posthumous-mark";
import { SignOutButton } from "@/app/app/sign-out-button";
import styles from "./app-shell.module.css";

export type ShellMemorial = { subjectId: string; displayName: string; deceased: boolean };

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const picked = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return picked.map((p) => p[0]?.toUpperCase() ?? "").join("");
}

export function AppShell({ children, email, memorials }: { children: ReactNode; email?: string; memorials: ShellMemorial[] }) {
  const pathname = usePathname();
  const { messages: t } = useLocale();
  const [navOpen, setNavOpen] = useState(false);
  const navId = useId();

  const match = pathname.match(/^\/app\/m\/([0-9a-f-]{36})(?:\/(\w+))?/);
  const currentId = match?.[1];
  const section = match?.[2] ?? "overview";
  const current = memorials.find((m) => m.subjectId === currentId);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setNavOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sections = currentId
    ? [
        { key: "overview", href: `/app/m/${currentId}`, label: t.overview, icon: ScrollText },
        { key: "voice", href: `/app/m/${currentId}/voice`, label: t.voice, icon: AudioLines },
        { key: "talk", href: `/app/m/${currentId}/talk`, label: t.talk, icon: MessageCircle },
      ]
    : [];

  return (
    <div className={styles.shell}>
      <a className="ph-skip" href="#app-main">
        {t.skip}
      </a>

      <aside className={styles.rail} aria-label="Posthumous">
        <div className={styles.railHead}>
          <Link href="/app" className={styles.brandLink}>
            <PosthumousMark size={32} title="Posthumous" />
            <span className={styles.brandText}>
              <span className={styles.brandName}>Posthumous</span>
              <span className={styles.brandTag}>{t.appTag}</span>
            </span>
          </Link>
          <button
            type="button"
            className={styles.menuToggle}
            aria-expanded={navOpen}
            aria-controls={navId}
            onClick={() => setNavOpen((value) => !value)}
          >
            <span className={styles.srOnly}>{navOpen ? t.closeMenu : t.openMenu}</span>
            {navOpen ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
          </button>
        </div>

        <div
          id={navId}
          className={`${styles.navWrap} ${navOpen ? styles.navOpen : ""}`}
          onClickCapture={(e) => {
            if ((e.target as HTMLElement).closest("a")) setNavOpen(false);
          }}
        >
          <nav aria-label={t.memorials}>
            <Link href="/app" className={styles.navItem} data-active={pathname === "/app" ? "true" : undefined}>
              <House size={17} aria-hidden />
              {t.memorials}
            </Link>

            {memorials.length > 0 ? (
              <ul className={styles.memorialList}>
                {memorials.map((m) => {
                  const active = m.subjectId === currentId;
                  return (
                    <li key={m.subjectId}>
                      <Link
                        href={`/app/m/${m.subjectId}`}
                        className={styles.memorialItem}
                        data-active={active ? "true" : undefined}
                        aria-current={active && section === "overview" ? "page" : undefined}
                      >
                        <span className={styles.avatar} data-deceased={m.deceased ? "true" : undefined} aria-hidden>
                          {initials(m.displayName)}
                        </span>
                        <span className={styles.memorialName}>{m.displayName}</span>
                      </Link>
                      {active ? (
                        <ul className={styles.sectionList}>
                          {sections.map((s) => (
                            <li key={s.key}>
                              <Link
                                href={s.href}
                                className={styles.sectionItem}
                                data-active={section === s.key ? "true" : undefined}
                                aria-current={section === s.key ? "page" : undefined}
                              >
                                <s.icon size={15} aria-hidden />
                                {s.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}

            <Link href="/app/new" className={styles.newItem} data-active={pathname === "/app/new" ? "true" : undefined}>
              <Plus size={16} aria-hidden />
              {t.newMemorial}
            </Link>
          </nav>

          <div className={styles.railFoot}>
            <LocaleSwitch />
            {email ? (
              <p className={styles.account}>
                <span>{t.account}</span>
                <strong title={email}>{email}</strong>
              </p>
            ) : null}
            <SignOutButton label={t.signOut} />
          </div>
        </div>
      </aside>

      <main id="app-main" className={styles.content} tabIndex={-1} aria-label={current?.displayName}>
        {children}
      </main>
    </div>
  );
}
