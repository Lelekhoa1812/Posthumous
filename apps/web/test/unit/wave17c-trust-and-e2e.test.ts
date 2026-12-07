import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { landingCopy } from "@/lib/i18n/landing";
import { legalCopy, legalPath } from "@/lib/i18n/legal";
import { authMessages } from "@/lib/i18n/messages";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const REPO_ROOT = resolve(WEB_ROOT, "../..");

function readWebFile(relPath: string): string {
  return readFileSync(resolve(WEB_ROOT, relPath), "utf8");
}

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), "utf8");
}

describe("Wave 17C bilingual trust pages & real-page app E2E", () => {
  it("provides all four App Router trust routes and allowlists them in proxy.ts", () => {
    for (const rel of [
      "src/app/(en)/privacy/page.tsx",
      "src/app/(en)/terms/page.tsx",
      "src/app/vi/privacy/page.tsx",
      "src/app/vi/terms/page.tsx",
    ]) {
      expect(existsSync(resolve(WEB_ROOT, rel)), `${rel} must exist`).toBe(true);
    }

    const proxySrc = readWebFile("src/proxy.ts");
    for (const route of ['"/privacy"', '"/terms"', '"/vi/privacy"', '"/vi/terms"']) {
      expect(proxySrc, `proxy.ts must allowlist ${route}`).toContain(route);
    }
  });

  it("grounds EN and VI Privacy Policy and Terms of Service in Posthumous's real architecture with EN/VI parity", () => {
    expect(legalPath("privacy", "en-AU")).toBe("/privacy");
    expect(legalPath("privacy", "vi-VN")).toBe("/vi/privacy");
    expect(legalPath("terms", "en-AU")).toBe("/terms");
    expect(legalPath("terms", "vi-VN")).toBe("/vi/terms");

    const privEn = legalCopy("privacy", "en-AU");
    const privVi = legalCopy("privacy", "vi-VN");
    expect(privEn.sections.length).toBe(privVi.sections.length);
    expect(privEn.sections.map((s) => s.id)).toEqual(privVi.sections.map((s) => s.id));
    expect(privEn.commitments.length).toBe(privVi.commitments.length);

    const privEnText = JSON.stringify(privEn);
    const privViText = JSON.stringify(privVi);
    expect(privEnText).toMatch(/foundation models/i);
    expect(privEnText).toMatch(/GDPR Article 17/i);
    expect(privEnText).toMatch(/EU AI Act/i);
    expect(privEnText).toMatch(/91\/2025\/QH15/);
    expect(privViText).toMatch(/mô hình nền tảng/i);
    expect(privViText).toMatch(/Điều 17 GDPR/i);
    expect(privViText).toMatch(/91\/2025\/QH15/);

    const termsEn = legalCopy("terms", "en-AU");
    const termsVi = legalCopy("terms", "vi-VN");
    expect(termsEn.sections.length).toBe(termsVi.sections.length);
    expect(termsEn.sections.map((s) => s.id)).toEqual(termsVi.sections.map((s) => s.id));
    expect(termsEn.commitments.length).toBe(termsVi.commitments.length);

    const termsEnText = JSON.stringify(termsEn);
    const termsViText = JSON.stringify(termsVi);
    expect(termsEnText).toMatch(/AI video likenesses/i);
    expect(termsEnText).toMatch(/heir/i);
    expect(termsEnText).toMatch(/unknown stays unknown/i);
    expect(termsEnText).toMatch(/arbitrary text/i);
    expect(termsViText).toMatch(/người thừa kế/i);
    expect(termsViText).toMatch(/chưa biết/i);

    // Zero fabricated certifications or fake corporate entities.
    for (const blob of [privEnText, privViText, termsEnText, termsViText]) {
      expect(blob).not.toMatch(/SOC\s*2|ISO\s*27001|HIPAA|Pty\s+Ltd|Inc\./i);
    }
  });

  it("links locale-aware Privacy Policy and Terms of Service in landing footer and sign-up form", () => {
    const landing = readWebFile("src/components/landing/landing-page.tsx");
    expect(landing).toContain('legalPath("privacy", locale)');
    expect(landing).toContain('legalPath("terms", locale)');

    const enLanding = landingCopy("en-AU");
    const viLanding = landingCopy("vi-VN");
    expect(enLanding.footerPrivacy).toBe("Privacy Policy");
    expect(enLanding.footerTerms).toBe("Terms of Service");
    expect(viLanding.footerPrivacy).toBe("Chính sách bảo mật");
    expect(viLanding.footerTerms).toBe("Điều khoản sử dụng");

    const creds = readWebFile("src/app/(en)/auth/credentials-form.tsx");
    expect(creds).toContain('legalPath("terms", locale)');
    expect(creds).toContain('legalPath("privacy", locale)');
    expect(creds).toContain("copy.authLegalPrefix");

    const enAuth = authMessages("en-AU");
    const viAuth = authMessages("vi-VN");
    expect(enAuth.authTermsLink).toBe("Terms of Service");
    expect(viAuth.authTermsLink).toBe("Điều khoản sử dụng");
    expect(enAuth.authPrivacyLink).toBe("Privacy Policy");
    expect(viAuth.authPrivacyLink).toBe("Chính sách bảo mật");
  });

  it("expands axe-audit.mjs to cover /privacy, /terms, /vi/privacy, /vi/terms in light & dark modes", () => {
    const axeScript = readRepoFile("scripts/ui/axe-audit.mjs");
    for (const marker of [
      'path: "/privacy", expectedLang: "en-AU"',
      'path: "/terms", expectedLang: "en-AU"',
      'path: "/vi/privacy", expectedLang: "vi"',
      'path: "/vi/terms", expectedLang: "vi"',
      '"privacy"',
      '"terms"',
      '"vi-privacy"',
      '"vi-terms"',
    ]) {
      expect(axeScript, `axe-audit.mjs must include ${marker}`).toContain(marker);
    }
  });

  it("wires scripts/ui/app-e2e.mjs into root package.json and CI browser-e2e without mock auth bypasses", () => {
    const e2eScript = readRepoFile("scripts/ui/app-e2e.mjs");
    for (const marker of [
      "landing-trust-bilingual-nav",
      "mobile-section-menu-signin",
      "auth-inplace-locale-switch",
      "auth-password-toggle-and-signup-legal",
      "dark-mode-computed-contrast",
      "invite-invalid-token-and-inplace-locale",
      "custom-candlelight-404-en-vi",
      "unauthenticated-app-and-api-gate",
      "--live",
      "APP_E2E_SESSION_COOKIE",
      "/api/auth/sign-in/email",
    ]) {
      expect(e2eScript, `app-e2e.mjs must include ${marker}`).toContain(marker);
    }

    const rootPkg = JSON.parse(readRepoFile("package.json")) as { scripts?: Record<string, string> };
    expect(rootPkg.scripts?.["ui:app-e2e"]).toBe("node scripts/ui/app-e2e.mjs --start-server");

    const ci = readRepoFile(".github/workflows/ci.yml");
    expect(ci).toContain("scripts/ui/app-e2e.mjs");
    expect(ci).toContain("pnpm ui:app-e2e");
  });
});
