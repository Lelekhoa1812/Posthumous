import Link from "next/link";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ph-auth-shell">
      <a className="ph-skip" href="#auth-main">
        Skip to sign-in form
      </a>
      <header
        style={{
          padding: "1rem 1.25rem",
          borderBottom: "1px solid var(--ph-line)",
          background: "var(--ph-surface)",
        }}
      >
        <Link href="/" style={{ textDecoration: "none", color: "var(--ph-ink)", fontFamily: "var(--ph-font-display)" }}>
          Posthumous
        </Link>
      </header>
      <div id="auth-main" className="ph-auth-main">
        <div className="ph-auth-card">{children}</div>
      </div>
    </div>
  );
}