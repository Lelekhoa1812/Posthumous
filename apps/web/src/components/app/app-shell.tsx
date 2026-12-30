"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Archive, AudioLines, BookOpen, FolderOpen, House, Menu, MessageCircle, Plus, ScrollText, Users, X, ShieldCheck } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { LocaleSwitch } from "@/components/locale/locale-switch";
import { useLocale } from "@/components/locale/locale-provider";
import { initials } from "./monogram";
import { PosthumousMark } from "@/components/brand/posthumous-mark";
import { SignOutButton } from "@/app/app/sign-out-button";
import styles from "./app-shell.module.css";

export type ShellMemorial = { subjectId: string; displayName: string; deceased: boolean; canManage: boolean; canFiles: boolean };

export function AppShell({ children, memorials }: { children: ReactNode; memorials: ShellMemorial[] }) {
  const pathname = usePathname();
  const { messages: t } = useLocale();
  const [navOpen, setNavOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const navId = useId();

  const match = pathname.match(/^\/app\/m\/([0-9a-f-]{36})(?:\/(\w+))?/);
  const currentId = match?.[1];
  const section = match?.[2] ?? "overview";
  const current = memorials.find((m) => m.subjectId === currentId);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || !navOpen) return;
      setNavOpen(false);
      menuRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  const sections = currentId
    ? [
        { key: "overview", href: `/app/m/${currentId}`, label: t.overview, icon: ScrollText },
        ...(current?.canManage
          ? [
              { key: "voice", href: `/app/m/${currentId}/voice`, label: current.deceased ? t.voice : t.voiceSelf, icon: AudioLines },
              { key: "stories", href: `/app/m/${currentId}/stories`, label: t.stories, icon: BookOpen },
              { key: "people", href: `/app/m/${currentId}/people`, label: t.people, icon: Users },
              { key: "exports", href: `/app/m/${currentId}/exports`, label: t.exports, icon: Archive },
            ]
          : []),
        ...(current?.canFiles ? [{ key: "uploads", href: `/app/m/${currentId}/uploads`, label: t.files, icon: FolderOpen }] : []),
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
            <PosthumousMark size={32} decorative />
            <span className={styles.brandName}>Posthumous</span>
          </Link>
          <button
            ref={menuRef}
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
            <Link href="/app/security" className={styles.newItem} data-active={pathname === "/app/security" ? "true" : undefined}>
              <ShieldCheck size={16} aria-hidden />
              {t.security}
            </Link>
            <LocaleSwitch />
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
