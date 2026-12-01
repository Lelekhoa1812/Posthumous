"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";

export function LandingNav() {
  const [open, setOpen] = useState(false);
  const menuId = useId();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header className="nav lp-header">
      <div className="wrap lp-header-bar">
        <Link className="lp-logo" href="/">
          <span className="lp-mark" aria-hidden="true">
            P
          </span>
          Posthumous
        </Link>

        <nav className="lp-desktop-nav" aria-label="Main">
          <a href="#citations">Citations</a>
          <a href="#enroll">Enrollment</a>
          <a href="#safety">Safety</a>
        </nav>

        <div className="lp-header-actions">
          <Link className="lp-link-quiet" href="/auth/sign-in">
            Sign in
          </Link>
          <Link className="lp-btn-primary" href="/auth/sign-up">
            Begin enrollment
          </Link>
          <button
            type="button"
            className="lp-menu-toggle"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="lp-menu-icon" aria-hidden="true" />
          </button>
        </div>
      </div>

      <nav
        id={menuId}
        className="lp-mobile-nav"
        data-open={open ? "true" : "false"}
        aria-label="Mobile"
        aria-hidden={!open}
      >
        <a href="#citations" onClick={() => setOpen(false)}>
          Citations
        </a>
        <a href="#enroll" onClick={() => setOpen(false)}>
          Enrollment
        </a>
        <a href="#safety" onClick={() => setOpen(false)}>
          Safety
        </a>
        <Link href="/auth/sign-in" onClick={() => setOpen(false)}>
          Sign in
        </Link>
        <Link className="lp-btn-primary" href="/auth/sign-up" onClick={() => setOpen(false)}>
          Begin enrollment
        </Link>
      </nav>
    </header>
  );
}