"use client";

import type { CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Eye, Menu, Pause, Play, Users } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PosthumousMark } from "@/components/brand/posthumous-mark";
import type { LandingCopy } from "@/lib/i18n/landing";
import { legalPath } from "@/lib/i18n/legal";
import type { AppLocale } from "@/lib/i18n/locale";
import { LanternBackdrop } from "./lantern-hero";
import { LandingLocale } from "./landing-locale";

const PHOTO_SRCS = {
  album: "/landing/album.jpg",
  tea: "/landing/tea.jpg",
  hands: "/landing/hands.jpg",
  close: "/landing/hero-poster.jpg",
} as const;

function SectionMenu({ t }: { t: LandingCopy }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    panel?.querySelector<HTMLAnchorElement>("a")?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const links = [...panel.querySelectorAll<HTMLAnchorElement>("a")];
      const first = links[0];
      const last = links[links.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        buttonRef.current?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    }

    function onPointer(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panel?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    }

    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div className="lp-menu">
      <button
        ref={buttonRef}
        type="button"
        className="lp-menu-btn"
        aria-expanded={open}
        aria-controls="lp-section-menu"
        aria-label={t.navMenu}
        onClick={() => setOpen((value) => !value)}
      >
        <Menu size={20} aria-hidden />
      </button>
      <div id="lp-section-menu" ref={panelRef} className="lp-menu-panel" hidden={!open} role="navigation" aria-label={t.navMenu}>
        <a href="#how" onClick={() => setOpen(false)}>
          {t.navHow}
        </a>
        <a href="#listen" onClick={() => setOpen(false)}>
          {t.navTalk}
        </a>
        <a href="#privacy" onClick={() => setOpen(false)}>
          {t.navPrivacy}
        </a>
        <Link href="/auth/sign-in" className="lp-menu-signin" onClick={() => setOpen(false)}>
          {t.signIn}
        </Link>
      </div>
    </div>
  );
}

function QuietRoom({ t, locale }: { t: LandingCopy; locale: AppLocale }) {
  const src = locale === "vi-VN" ? "/landing/grandma-vi.mp3?v=2" : "/landing/grandma-en.mp3?v=2";
  const heardVi = locale === "vi-VN";
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    setPlaying(false);
  }, [src]);

  async function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    try {
      await audio.play();
    } catch {
      setPlaying(false);
    }
  }

  return (
    <div className="lp-room">
      <div className="lp-room-head">
        <span className="lp-portrait" aria-hidden>
          L
        </span>
        <div>
          <p className="lp-room-name">{t.talkName}</p>
          <p className="lp-room-example">{t.talkExample}</p>
        </div>
        <button
          type="button"
          className={playing ? "lp-play is-playing" : "lp-play"}
          onClick={toggle}
          aria-pressed={playing}
          aria-label={playing ? t.talkPause : t.talkPlay}
        >
          {playing ? <Pause size={18} aria-hidden /> : <Play size={18} fill="currentColor" strokeWidth={0} aria-hidden />}
        </button>
      </div>
      <div className={playing ? "lp-wave is-playing" : "lp-wave"} aria-hidden>
        {Array.from({ length: 36 }, (_, i) => (
          <span key={i} style={{ "--i": i } as CSSProperties} />
        ))}
      </div>
      <audio ref={audioRef} src={src} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <p className="lp-caption" lang={heardVi ? "vi" : "en"}>
        {heardVi ? t.talkLine1 : t.talkLine1En}
      </p>
      <p className="lp-caption-sub" lang={heardVi ? "en" : "vi"}>
        {heardVi ? t.talkLine1En : t.talkLine1}
      </p>
    </div>
  );
}

function footerYear() {
  return new Date().getFullYear();
}

function subscribeYear(onChange: () => void) {
  const id = window.setInterval(onChange, 60_000);
  return () => window.clearInterval(id);
}

function footerYearServerSnapshot() {
  return 2026;
}

export function LandingPage({ t, locale }: { t: LandingCopy; locale: AppLocale }) {
  const year = useSyncExternalStore(subscribeYear, footerYear, footerYearServerSnapshot);
  return (
    <div className="lp">
      <a className="ph-skip" href="#lp-main">
        {t.skipToMain}
      </a>

      <header className="lp-nav">
        <div className="lp-wrap lp-nav-row">
          <Link href={locale === "vi-VN" ? "/vi" : "/"} className="lp-brand" aria-label="Posthumous">
            <PosthumousMark size={30} title="Posthumous" />
            <span>Posthumous</span>
          </Link>
          <nav aria-label={t.navMenu} className="lp-links">
            <a href="#how">{t.navHow}</a>
            <a href="#listen">{t.navTalk}</a>
            <a href="#privacy">{t.navPrivacy}</a>
          </nav>
          <div className="lp-nav-actions">
            <LandingLocale locale={locale} label={t.languageLabel} />
            <SectionMenu t={t} />
            <Link href="/auth/sign-in" className="lp-link-quiet">
              {t.signIn}
            </Link>
          </div>
        </div>
      </header>

      <main id="lp-main">
        <section className="lp-hero" aria-labelledby="hero-title">
          <LanternBackdrop
            copy={{
              label: t.lanternLabel,
              placeholder: t.lanternPlaceholder,
              action: t.lanternAction,
              hint: t.lanternHint,
              sent: t.lanternSent,
            }}
          />
          <div className="lp-wrap lp-hero-inner">
            <div className="lp-hero-copy">
              <p className="lp-eyebrow lp-enter" style={{ "--d": "80ms" } as CSSProperties}>
                {t.heroEyebrow}
              </p>
              <h1 id="hero-title" className="lp-hero-title lp-enter" style={{ "--d": "160ms" } as CSSProperties}>
                {t.heroTitle}
              </h1>
              <p className="lp-hero-lead lp-enter" style={{ "--d": "260ms" } as CSSProperties}>
                <span className="lp-hero-lead-full">{t.heroLead}</span>
                <span className="lp-hero-lead-short">{t.heroLeadShort}</span>
              </p>
              <div className="lp-actions lp-enter" style={{ "--d": "420ms" } as CSSProperties}>
                <Link href="/auth/sign-up" className="lp-btn lp-btn-glow lp-btn-lg">
                  {t.create}
                  <ArrowRight size={18} aria-hidden />
                </Link>
                <a href="#how" className="lp-text-link">
                  {t.heroSecondary}
                </a>
              </div>
            </div>
          </div>
        </section>

        <section id="how" className="lp-section lp-how" aria-labelledby="how-title">
          <div className="lp-wrap lp-split">
            <div className="lp-split-copy">
              <h2 id="how-title" className="lp-h2">
                {t.howTitle}
              </h2>
              <p className="lp-lead">{t.howLead}</p>
              <p className="lp-fact">
                <span className="lp-flame" aria-hidden />
                {t.heroFact}
              </p>
              <ol className="lp-steps">
                {[
                  [t.how1Title, t.how1Body],
                  [t.how2Title, t.how2Body],
                  [t.how3Title, t.how3Body],
                ].map(([title, body], i) => (
                  <li key={title}>
                    <span className="lp-step-num" aria-hidden>
                      {i + 1}
                    </span>
                    <div>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <figure className="lp-photo lp-photo-tall">
              <Image src={PHOTO_SRCS.album} alt={t.photoAlbumAlt} fill sizes="(max-width: 900px) 100vw, 46vw" />
            </figure>
          </div>
        </section>

        <section className="lp-section lp-story" aria-labelledby="story-title">
          <div className="lp-wrap lp-split lp-split-flip">
            <figure className="lp-photo lp-photo-tall">
              <Image src={PHOTO_SRCS.tea} alt={t.photoTeaAlt} fill sizes="(max-width: 900px) 100vw, 46vw" />
            </figure>
            <div className="lp-split-copy">
              <h2 id="story-title" className="lp-h2">
                {t.storyTitle}
              </h2>
              <p className="lp-lead">{t.storyBody}</p>
              <blockquote className="lp-quote">{t.storyQuote}</blockquote>
            </div>
          </div>
        </section>

        <section id="listen" className="lp-section lp-talk" aria-labelledby="talk-title">
          <div className="lp-wrap lp-split">
            <div className="lp-split-copy">
              <h2 id="talk-title" className="lp-h2">
                {t.talkTitle}
              </h2>
              <p className="lp-lead">{t.talkBody}</p>
            </div>
            <QuietRoom t={t} locale={locale} />
          </div>
        </section>

        <section id="privacy" className="lp-section lp-privacy" aria-labelledby="privacy-title">
          <div className="lp-wrap lp-split lp-split-flip">
            <figure className="lp-photo lp-photo-wide">
              <Image src={PHOTO_SRCS.hands} alt={t.photoHandsAlt} fill sizes="(max-width: 900px) 100vw, 52vw" />
            </figure>
            <div className="lp-split-copy">
              <h2 id="privacy-title" className="lp-h2">
                {t.privacyTitle}
              </h2>
              <ul className="lp-promises">
                <li>
                  <Users size={20} aria-hidden />
                  {t.privacy1}
                </li>
                <li>
                  <Eye size={20} aria-hidden />
                  {t.privacy2}
                </li>
                <li>
                  <Pause size={20} aria-hidden />
                  {t.privacy3}
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section className="lp-section lp-lang" aria-labelledby="lang-title">
          <div className="lp-wrap lp-lang-inner">
            <h2 id="lang-title" className="lp-lang-title" lang="vi">
              {t.langTitle}
            </h2>
            <p className="lp-lead">{t.langBody}</p>
          </div>
        </section>

        <section className="lp-section lp-close" aria-labelledby="close-title">
          <Image src={PHOTO_SRCS.close} alt={t.photoCloseAlt} fill sizes="100vw" className="lp-close-bg" />
          <div className="lp-wrap lp-close-inner">
            <h2 id="close-title" className="lp-h2">
              {t.closeTitle}
            </h2>
            <p className="lp-lead">{t.closeBody}</p>
            <Link href="/auth/sign-up" className="lp-btn lp-btn-glow lp-btn-lg">
              {t.create}
              <ArrowRight size={18} aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-grid">
          <div>
            <Link href={locale === "vi-VN" ? "/vi" : "/"} className="lp-brand">
              <PosthumousMark size={28} title="Posthumous" />
              <span>Posthumous</span>
            </Link>
            <p>{t.footerTag}</p>
          </div>
          <nav aria-label={t.footerProduct}>
            <p className="lp-footer-head">{t.footerProduct}</p>
            <a href="#how">{t.navHow}</a>
            <a href="#listen">{t.navTalk}</a>
            <a href="#privacy">{t.navPrivacy}</a>
          </nav>
          <nav aria-label={t.footerAccount}>
            <p className="lp-footer-head">{t.footerAccount}</p>
            <Link href="/auth/sign-in">{t.signIn}</Link>
            <Link href="/auth/sign-up">{t.create}</Link>
          </nav>
          <nav aria-label={t.footerLegal}>
            <p className="lp-footer-head">{t.footerLegal}</p>
            <Link href={legalPath("privacy", locale)}>{t.footerPrivacy}</Link>
            <Link href={legalPath("terms", locale)}>{t.footerTerms}</Link>
          </nav>
        </div>
        <div className="lp-wrap lp-legal">
          <span>© {year} Posthumous</span>
          <span>{t.credits}</span>
        </div>
      </footer>
    </div>
  );
}
