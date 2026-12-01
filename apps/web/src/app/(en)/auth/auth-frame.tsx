import { PosthumousMark } from "@/components/brand/posthumous-mark";
import { LandingLocale } from "@/components/landing/landing-locale";
import type { AuthMessages } from "@/lib/i18n/messages";
import { htmlLang, type AppLocale } from "@/lib/i18n/locale";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./auth.module.css";

type AuthFrameProps = {
  locale: AppLocale;
  copy: AuthMessages;
  sentence: ReactNode;
  support: string;
  children: ReactNode;
};

export function AuthFrame({ locale, copy, sentence, support, children }: AuthFrameProps) {
  return (
    <div className={styles.shell} lang={htmlLang(locale)}>
      <a className="ph-skip" href="#auth-main">
        {copy.authSkip}
      </a>
      <div className={styles.night}>
        <div className={styles.media}>
          <Image
            src="/landing/hero-poster.jpg"
            alt={copy.authPhotoAlt}
            fill
            priority
            sizes="(max-width: 959px) 100vw, 46vw"
            className={styles.photo}
          />
          <div className={styles.veil} aria-hidden="true" />
        </div>
        <div className={styles.nightInner}>
          <div className={styles.nightTop}>
            <Link href="/" className={styles.brand} aria-label={copy.authBrandAria}>
              <PosthumousMark size={32} title="Posthumous" />
              <span>Posthumous</span>
            </Link>
            <LandingLocale locale={locale} />
          </div>
          <div className={styles.nightCopy}>
            <p className={styles.sentence}>{sentence}</p>
            <p className={styles.support}>{support}</p>
          </div>
        </div>
      </div>
      <main id="auth-main" className={styles.main} tabIndex={-1}>
        <div className={styles.panel}>{children}</div>
      </main>
    </div>
  );
}