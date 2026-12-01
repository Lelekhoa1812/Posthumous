"use client";

import Link from "next/link";
import { Host_Grotesk } from "next/font/google";
import { LandingNav } from "./landing-nav";
import { MemorialProductMock } from "./memorial-product-mock";

const hostGrotesk = Host_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-host-grotesk",
  display: "swap",
});

const HERO_IMG = "/assets/img/photo-f2151500-1280.jpg";
const HERO_SRCSET =
  "/assets/img/photo-f2151500-500.jpg 500w, /assets/img/photo-f2151500-960.jpg 960w, /assets/img/photo-f2151500-1280.jpg 1280w";

export function LandingPage() {
  return (
    <div className={`lp-page ${hostGrotesk.variable}`}>
      <a className="ph-skip" href="#main">
        Skip to content
      </a>

      <LandingNav />

      <main id="main" className="lp-main">
        <section className="hero lp-hero" aria-labelledby="hero-h">
          <div className="wrap">
            <div className="lp-hero-grid">
              <div>
                <p className="lp-kicker">4 interaction modes · English and Vietnamese</p>
                <h1 id="hero-h" className="lp-h1">
                  Evidence legacy software for families
                </h1>
                <p className="lp-lede">
                  Memorial answers must cite approved records the viewer may open. Activation after death
                  requires a verified death record, not inactivity.
                </p>
                <div className="lp-actions">
                  <Link className="lp-btn-primary" href="/auth/sign-up">
                    Begin enrollment
                  </Link>
                  <a className="lp-btn-secondary" href="#citations">
                    See citation inspector
                  </a>
                </div>
              </div>
              <div className="lp-hero-media">
                <MemorialProductMock />
                <div className="lp-policy-card">
                  <strong>Synthetic voice and avatar blocked</strong>
                  Policy epoch locked server-side (ADR 0005).
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section lp-section" id="citations" aria-labelledby="citations-h">
          <div className="wrap">
            <div className="lp-split">
              <div>
                <h2 id="citations-h" className="lp-h2">
                  Memorial session with citations
                </h2>
                <p className="lp-lede">
                  The labelled AI simulation composes answers from approved evidence. The source inspector
                  opens only what the viewer is authorised to see.
                </p>
                <Link className="lp-btn-primary" href="/auth/sign-up">
                  Start a workspace
                </Link>
              </div>
              <div>
                <img
                  className="lp-hero-photo"
                  src={HERO_IMG}
                  srcSet={HERO_SRCSET}
                  sizes="(max-width: 959px) 100vw, 36rem"
                  width={1280}
                  height={554}
                  alt="Reading room tables under warm lamps"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            </div>
          </div>
        </section>

        <section
          className="section lp-section lp-section-tight-top"
          id="enroll"
          aria-labelledby="enroll-h"
        >
          <div className="wrap">
            <h2 id="enroll-h" className="lp-h2">
              Enrollment captures consent before capture
            </h2>
            <p className="lp-lede">
              Adult subjects enroll with purpose-specific consent, an audience matrix and a named executor.
            </p>
            <div className="lp-cards">
              <article className="lp-card">
                <h3>Enrollment identity gate</h3>
                <p>Adult subjects enroll themselves with verified checks.</p>
              </article>
              <article className="lp-card">
                <h3>Enrollment audience matrix</h3>
                <p>Show exactly what is shared with whom. No prechecked boxes.</p>
              </article>
              <article className="lp-card">
                <h3>Enrollment executor authority</h3>
                <p>Posthumous activation waits on verified death and executor approval.</p>
              </article>
            </div>
          </div>
        </section>

        <section className="section lp-section" id="safety" aria-labelledby="safety-h">
          <div className="wrap">
            <div className="lp-split">
              <div>
                <h2 id="safety-h" className="lp-h2">
                  Safety controls are part of the interface
                </h2>
                <p className="lp-lede">
                  Neutral system responses stay visually distinct. Session stop, downgrade and dispute freeze are
                  always reachable. No streaks, bait or emotional push.
                </p>
                <Link className="lp-btn-primary" href="/auth/sign-up">
                  Begin enrollment
                </Link>
              </div>
              <MemorialProductMock />
            </div>
          </div>
        </section>
      </main>

      <footer className="footer footer--columns lp-footer">
        <div className="wrap lp-footer-grid">
          <div>
            <div className="lp-footer-brand">Posthumous</div>
            <p className="lp-footer-line">Evidence-grounded digital legacy for private families.</p>
          </div>
          <div className="lp-footer-col">
            <p className="lp-footer-label">Product</p>
            <a href="#citations">Memorial citations</a>
            <a href="#enroll">Enrollment</a>
          </div>
          <div className="lp-footer-col">
            <p className="lp-footer-label">Account</p>
            <Link href="/auth/sign-in">Sign in</Link>
            <Link href="/auth/sign-up">Create account</Link>
          </div>
          <div className="lp-footer-col">
            <p className="lp-footer-label">Contact</p>
            <a href="mailto:hello@posthumous.example">hello@posthumous.example</a>
          </div>
        </div>
        <div className="wrap lp-footer-credit">
          Photographs: Wikimedia Commons contributors (stand-ins for client photography).
        </div>
      </footer>
    </div>
  );
}