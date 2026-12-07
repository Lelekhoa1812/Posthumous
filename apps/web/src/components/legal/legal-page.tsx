import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { PosthumousMark } from "@/components/brand/posthumous-mark";
import { legalCopy, legalPath, type LegalDoc } from "@/lib/i18n/legal";
import { htmlLang, type AppLocale } from "@/lib/i18n/locale";
import { LegalLocaleSwitch } from "./legal-locale-switch";
import styles from "./legal.module.css";

export function LegalPage({ doc, locale }: { doc: LegalDoc; locale: AppLocale }) {
  const copy = legalCopy(doc, locale);
  const homeHref = locale === "vi-VN" ? "/vi" : "/";
  const companionDoc: LegalDoc = doc === "privacy" ? "terms" : "privacy";
  const companionHref = legalPath(companionDoc, locale);
  const privacyHref = legalPath("privacy", locale);
  const termsHref = legalPath("terms", locale);

  return (
    <div className={styles.shell} lang={htmlLang(locale)}>
      <a className="ph-skip" href="#legal-main">
        {copy.skipToMain}
      </a>

      <header className={styles.header}>
        <div className={`${styles.wrap} ${styles.headerRow}`}>
          <Link href={homeHref} className={styles.brand} aria-label="Posthumous">
            <PosthumousMark size={28} title="Posthumous" />
            <span>Posthumous</span>
          </Link>
          <div className={styles.headerActions}>
            <Link href={companionHref} className={styles.headerLink}>
              {copy.companionTitle}
            </Link>
            <LegalLocaleSwitch doc={doc} locale={locale} label={copy.languageLabel} />
          </div>
        </div>
      </header>

      <main id="legal-main" className={styles.main} tabIndex={-1}>
        <div className={styles.wrap}>
          <Link href={homeHref} className={styles.backLink}>
            <ArrowLeft size={16} aria-hidden />
            <span>{copy.backToHome}</span>
          </Link>

          <section className={styles.hero} aria-labelledby="legal-title">
            <p className={styles.eyebrow}>{copy.eyebrow}</p>
            <h1 id="legal-title" className={styles.title}>
              {copy.title}
            </h1>
            <p className={styles.lead}>{copy.lead}</p>
            <p className={styles.updated}>{copy.updated}</p>
          </section>

          <section className={styles.commitments} aria-labelledby="commitments-heading">
            <h2 id="commitments-heading" className={styles.commitmentsTitle}>
              {copy.commitmentsHeading}
            </h2>
            <ul className={styles.commitmentGrid}>
              {copy.commitments.map((item) => (
                <li key={item.title} className={styles.commitmentItem}>
                  <h3 className={styles.commitmentHead}>{item.title}</h3>
                  <p className={styles.commitmentBody}>{item.body}</p>
                </li>
              ))}
            </ul>
          </section>

          <nav className={styles.toc} aria-label={copy.tocLabel}>
            <p className={styles.tocLabel}>{copy.tocLabel}</p>
            <ol className={styles.tocList}>
              {copy.sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className={styles.tocLink}>
                    {section.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className={styles.sections}>
            {copy.sections.map((section, index) => (
              <section key={section.id} id={section.id} className={styles.section} aria-labelledby={`sec-${section.id}`}>
                <p className={styles.sectionIndex} aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <h2 id={`sec-${section.id}`} className={styles.sectionHeading}>
                  {section.heading}
                </h2>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className={styles.paragraph}>
                    {paragraph}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 ? (
                  <ul className={styles.bullets}>
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>

          <aside className={styles.companion} aria-labelledby="companion-heading">
            <div className={styles.companionCopy}>
              <p className={styles.companionEyebrow}>{copy.companionEyebrow}</p>
              <h2 id="companion-heading" className={styles.companionTitle}>
                {copy.companionTitle}
              </h2>
              <p className={styles.companionBody}>{copy.companionBody}</p>
            </div>
            <div className={styles.companionActions}>
              <Link href={companionHref} className={styles.primaryLink}>
                {copy.companionAction}
              </Link>
              <Link href="/auth/sign-in" className={styles.secondaryLink}>
                {copy.signInAction}
              </Link>
            </div>
          </aside>
        </div>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.wrap} ${styles.footerRow}`}>
          <p className={styles.copyright}>© 2026 Posthumous</p>
          <nav className={styles.footerNav} aria-label={copy.eyebrow}>
            <Link href={homeHref} className={styles.footerLink}>
              {copy.footerHome}
            </Link>
            <Link href={privacyHref} className={styles.footerLink}>
              {copy.footerPrivacy}
            </Link>
            <Link href={termsHref} className={styles.footerLink}>
              {copy.footerTerms}
            </Link>
            <Link href="/auth/sign-in" className={styles.footerLink}>
              {copy.footerSignIn}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
