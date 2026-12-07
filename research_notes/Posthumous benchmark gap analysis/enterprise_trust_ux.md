# Enterprise trust, security and accessibility UX: benchmark notes for Posthumous

Research date: 2026-12-07. Public sources only. Tool budget used: about 15 calls (5 searches, 6 fetches, 4 searches for gaps). Items marked UNVERIFIED were not confirmed against a primary source in this pass. Coverage is thin for 1Password, Notion, Linear, Slack, Stripe, Google/Apple, ISO 27701, SOC 2, GDPR, bilingual/Vietnamese typography, hreflang and live-transcript ARIA. Those are listed as gaps, not findings.

## 1. Step-up re-authentication, sensitive actions, sessions (NIST, GitHub, OWASP)

### Takeaway
NIST SP 800-63B-4 (final, July 2025) sets explicit reauthentication timeouts per AAL, and GitHub's sudo mode is the clearest public example of a sensitive-action re-auth pattern: a named list of gated actions, a fixed window, and a timer that resets on each sensitive action.

### Cited Findings
- NIST SP 800-63B-4 is final, dated July 2025, and supersedes SP 800-63B (2020). Section 5.2 restructures reauthentication and moves the timeout values into the AAL sections. — [NIST SP 800-63B-4 PDF](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-63B-4.pdf); [NIST change log](https://pages.nist.gov/800-63-4/sp800-63b/changelog)
- AAL1 reauthentication: overall timeout SHALL be defined, SHOULD be no more than 30 days. Inactivity timeout MAY apply. — [NIST AAL page](https://pages.nist.gov/800-63-4/sp800-63b/aal)
- AAL2 reauthentication: overall timeout SHALL be defined, SHOULD be no more than 24 hours. Inactivity timeout SHOULD be no more than 1 hour. — [NIST AAL page](https://pages.nist.gov/800-63-4/sp800-63b/aal)
- AAL3 reauthentication: overall timeout SHALL be no more than 12 hours. Inactivity timeout SHOULD be no more than 15 minutes. — [NIST AAL page](https://pages.nist.gov/800-63-4/sp800-63b/aal)
- AAL2 phishing resistance: verifiers SHALL offer at least one phishing-resistant option; SHOULD encourage its use where practical. AAL3 cryptographic authenticator SHALL have a non-exportable private key and SHALL provide phishing resistance. — [NIST AAL page](https://pages.nist.gov/800-63-4/sp800-63b/aal)
- At AAL2, after an inactivity timeout (but before the overall timeout), the verifier MAY allow reauthentication with a password or biometric plus the session secret. The session-secret rules (Section 5.1) were not retrieved. — [NIST AAL page](https://pages.nist.gov/800-63-4/sp800-63b/aal)
- GitHub sudo mode gates: account deletion, changing linked email, adding SSH keys, approving third-party apps; creating/removing client secrets and PATs, revoking all tokens; webhook create/view/edit/delete and delivery redelivery; org membership and invitations, team roles; org 2FA enforcement and security settings; enterprise settings; rulesets; viewing, downloading or regenerating recovery codes. — [GitHub sudo mode](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode)
- GitHub sudo accepted methods: password, passkey, security key, GitHub Mobile (number matching), TOTP code, code sent to social-login email. SMS is not accepted; if SMS is the only 2FA method, the password is required. — [GitHub sudo mode](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode)
- GitHub sudo timeout: "a two-hour session timeout period before prompting you for authentication again"; any sensitive action in that period resets the timer. — [GitHub sudo mode](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode). Note: an older GitHub Enterprise Server page also states two hours; the search snippet did not confirm it for GitHub.com beyond the fetched page.
- OWASP ASVS 5.0 chapter list includes V6 Authentication and V7 Session Management (also V8 Authorization, V14 Data Protection, V16 Security Logging and Error Handling). — [ASVS 5.0 directory](https://github.com/OWASP/ASVS/tree/master/5.0/en). Requirement IDs, total count and release date were not retrieved (page did not state them).
- ASVS 4.0.3 session items (search snippet, older version, treat as background): new session token on authentication; HttpOnly on session cookies; periodic reauthentication where users can stay logged in; TLS mandatory for session management. — [ASVS 4.0.3 V3](https://github.com/OWASP/ASVS/blob/v4.0.3/4.0/en/0x12-V3-Session-management.md)
- OWASP Session Management Cheat Sheet advises invalidating sessions after reauthentication and rotating tokens (search snippet summary). — [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

### Inferences
- The NIST AAL2 defaults (24h overall, 1h idle) are a reasonable benchmark for a sensitive-action window in Posthumous. The GitHub 2h sudo window is stricter per action than NIST's overall figure, and sits between NIST AAL2 and AAL3 timeouts.
- Posthumous's "step-up" should match GitHub's shape: an explicit list of gated actions (e.g. consent changes, export, erasure, voice enablement, sharing/invites), a short fixed window, a timer that resets on use, and a visible reason ("Confirm it's you to export memories").
- Phishing-resistant options (passkey/security key) are a NIST AAL2 requirement that has to be offered, not just a preference. Confirm Posthumous offers at least one such option before claiming AAL2 alignment.
- Password-only step-up is weaker than GitHub's list; if Posthumous allows only password plus email OTP for step-up, this is a gap to flag.

### Gaps
- NIST Section 5.1 session-secret and Section 5.2 binding rules were not fetched. Need the full PDF to state precise requirements.
- 1Password, Stripe dashboard, Google and Apple sensitive-action re-auth UX, WebAuthn/passkey UX guidance (W3C/FIDO), TOTP specifics (RFC 6238) and session-device list UX were not researched.
- The GitHub 2h timeout was confirmed on the fetched GitHub.com page only. Check the current GitHub page directly before quoting externally.
- ASVS 5.0 requirement IDs (e.g. V6.x.y, V7.x.y) need the official repo's requirement files.

## 2. Audit trail, data-subject controls (export, erasure), trust centre, certifications

### Takeaway
Not researched in this pass beyond what is needed for the legal items in section 3. The benchmark items below are unverified and need a second pass before anyone cites them.

### Cited Findings
- No sourced findings collected for Notion, Linear, Slack, GitHub audit log, consent receipts, trust-centre pages, ISO 27701 or SOC 2 in this pass.
- Statutory tort for serious invasions of privacy in Australia commenced 10 June 2025 and applies only to conduct after that date. — [OAIC statutory tort page](https://www.oaic.gov.au/privacy/your-privacy-rights/more-privacy-rights/statutory-tort-for-serious-invasions-of-privacy) (summary taken from search snippet; the OAIC page itself was not fetched); corroborated by [K&L Gates summary](https://www.klgates.com/thought-leadership/The-New-Australian-Statutory-Tort-for-Serious-Invasions-of-Privacy-What-Does-It-Currently-Look-Like-10-1-2024) (search snippet only)

### Inferences
- Posthumous's audit events and policy_epoch revocation are a strong base for a user-visible "activity" page. Benchmark UX should show: who/what/when/where (device, location at coarse level), the action, and a revoke control for each session or grant.
- Export (GDPR Art. 20 portability, machine-readable) and erasure (Art. 17) UX should be designed in one place with status, expiry of download links and a confirmation step; Posthumous's erasure DAG should be visible as a status timeline, not a single yes/no.

### Gaps
- GDPR Art. 15, 17, 20 text, EDPB guidance on erasure and portability, and response deadlines (one month, Art. 12(3)) were not fetched. Mark as UNVERIFIED until checked against EUR-Lex.
- ISO/IEC 27701 and SOC 2 expectations for a small SaaS (scope, evidence, sub-processor management) not researched.
- Vendor audit-log UX (GitHub audit log, Slack, Linear, Notion) not researched.

## 3. Privacy policy and terms pages; Australian Privacy Act, children's code, sensitive data

### Takeaway
Australia's statutory tort is live (since 10 June 2025), and the OAIC's Children's Online Privacy Code was due for registration by 10 December 2026. Today is 7 December 2026, so the code's status must be checked before publishing a policy that cites it.

### Cited Findings
- Privacy and Other Legislation Amendment Act 2024 required the OAIC to develop and register a Children's Online Privacy Code by 10 December 2026; it must address how the APPs apply to children's online privacy. — [OAIC Children's Online Privacy Code page](https://www.oaic.gov.au/privacy/privacy-registers/privacy-codes/childrens-online-privacy-code) (search snippet; page not fetched)
- Exposure draft released 31 March 2026; consultation open until 5 June 2026. — [MinterEllison summary](https://www.minterellison.com/insights/2026/05/oaics-childrens-online-privacy-code-what-to-expect) (search snippet; not fetched)
- No source in this pass confirmed the final code's registration. — Gap.
- Bills Digest No. 16 2024-25 covers the Privacy and Other Legislation Amendment Bill. — [APH Bills Digest](https://www.aph.gov.au/Parliamentary_Business/Bills_Legislation/bd/bd2425/25bd016) (not fetched)

### Inferences
- A Posthumous privacy page should state whether any user can be a minor (age gating, parental/heir consent). Because the product involves voice of a deceased person and an heir attestation, the children's code is relevant if any subject or user could be under 18. Confirm before publishing.
- Voice and biometric-like data (voice cloning, ADR 0007 in this repo) should be a named sensitive category in both EN and VI pages, with purpose, retention, deletion and the AI label disclosed in plain language.
- Layered notice pattern: a short summary at the top, then sections on what is collected, why, who receives it (sub-processors), where it is stored, how long it is kept (table), and how to exercise rights. Keep the sub-processor list linked to a dated, versioned page.

### Gaps
- EU/GDPR transparency requirements (Art. 13/14 content list) and EDPB guidance not fetched.
- Retention-table exemplars from comparable SaaS not researched.
- Accessibility of legal pages (plain-language standard, reading level) not researched.
- Whether the Privacy Act's APP 11 security and notifiable data breach obligations need a specific page statement was not researched.

## 4. WCAG 2.2 AA new criteria and automated-testing coverage

### Takeaway
WCAG 2.2 adds nine criteria since 2.1. Three are most relevant to Posthumous's auth and voice flows: 2.4.11 (focus not obscured), 2.5.7 (dragging alternatives) and 3.3.8 (accessible authentication). Automated tools (axe-core) catch a meaningful share of issues but cannot cover the rest; manual testing is required.

### Cited Findings
- The nine WCAG 2.2 new criteria: 2.4.11 Focus Not Obscured (Minimum) AA; 2.4.12 Focus Not Obscured (Enhanced) AAA; 2.4.13 Focus Appearance AAA; 2.5.7 Dragging Movements AA; 2.5.8 Target Size (Minimum) AA; 3.2.6 Consistent Help A; 3.3.7 Redundant Entry A; 3.3.8 Accessible Authentication (Minimum) AA; 3.3.9 Accessible Authentication (Enhanced) AAA. — [W3C What's New in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)
- 2.5.8 requires pointer targets of at least 24x24 CSS px, or spacing such that the 24px offset circle around each target does not intersect another target. Inline text links are exempt. W3C recommends meeting 2.5.5 Enhanced (44x44) for important controls. — [W3C Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum) (search snippet confirmed the core rule)
- WCAG 2.2 was published as a W3C Recommendation on 5 October 2023. — [W3C What's New](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/) (search snippet)
- Deque (vendor study, 2021, 2,000+ audits, 13,000+ pages): axe-based automated tests found 57.38% of total issues by volume, and automated issues for 16 of 50 WCAG 2.1 AA success criteria. Deque reports 80.39% combined with its semi-automated Intelligent Guided Testing. Vendor data; not independent. — [Deque 57% study](https://www.deque.com/blog/automated-testing-study-identifies-57-percent-of-digital-accessibility-issues)
- The commonly cited figure is 20 to 30% of success criteria automatable. — [Deque coverage page](https://www.deque.com/automated-accessibility-testing-coverage/) (search snippet, vendor source)

### Inferences
- Concrete CI checks mapped to WCAG 2.2 AA that axe can automate: 2.5.8 target size (axe rule `target-size`), 2.4.11 partially (focus obscured by sticky headers can be tested with a script that checks bounding boxes), and 3.3.8 only partially (axe cannot judge whether a cognitive test is needed).
- Manual test scripts still needed: drag alternatives in any reordering UI; accessible auth flows (paste into password fields, passkey option, no cognitive transcription test without alternative); consistent help placement across sign-in and sign-up pages (3.2.6); redundant entry (3.3.7) across the multi-step consent and export flows.
- Dark-mode contrast needs its own test matrix. Tokens defined per theme should be checked for both themes with the same axe run and a contrast ratio gate (4.5:1 normal text, 3:1 large text and UI components, 3.1.4 and 1.4.11).

### Gaps
- WCAG 2.2 normative text (SC wording for 2.4.11, 3.3.8 exceptions) not fetched.
- Dark-mode contrast pitfalls (e.g. focus rings on dark backgrounds, disabled-state contrast exemption, translucent overlays) not sourced.
- Screen-reader patterns for live voice/transcript UIs (aria-live politeness, role=log, transcript update throttling, reduced-motion behaviour) not researched.

## 5. Bilingual EN and VI UX, typography, hreflang, locale switching

### Takeaway
Not researched in this pass. No sourced findings.

### Cited Findings
- None collected.

### Inferences
- Testable criteria Posthumous should adopt, without a primary source yet: VI diacritics render with no clipping at the configured line-height (test strings with stacked marks such as ệ, ữ, ơ); font fallback covers full VI character set; locale switch preserves form state, route and focus; hreflang pairs exist for every indexed public page; no English-only strings in VI build (machine-translation leak check against a string-key allowlist).

### Gaps
- All items above require sources: W3C i18n, Google Search hreflang docs, Unicode CLDR for number/date formats, and VI font guidance.
- Machine-translation leak detection approaches not researched.

## 6. Security headers and web hardening (Next.js / Vercel)

### Takeaway
Next.js 16 documents a nonce-based CSP via proxy that forces dynamic rendering and is incompatible with Partial Prerendering. Permissions-Policy `microphone=(self)` is the right setting for a voice feature that runs on the same origin.

### Cited Findings
- Next.js CSP guide (last updated 2026-11-16) provides a proxy-based nonce policy with `script-src 'self' 'nonce-…' 'strict-dynamic'`, `style-src 'self' 'nonce-…'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `upgrade-insecure-requests`. — [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy)
- Nonces require dynamic rendering on every page: "Static optimization and Incremental Static Regeneration (ISR) are disabled", pages "cannot be cached by CDNs without additional configuration", and "Partial Prerendering (PPR) is incompatible with nonce-based CSP". — [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy)
- Next.js offers experimental hash-based CSP via SRI (`experimental.sri`, App Router only; v14.0.0 and v16.2.0 Turbopack support). — [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy)
- Dev builds need `'unsafe-eval'` for React debugging; production does not. — [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy)
- Permissions-Policy syntax: `microphone=()` disables microphone at top level and in all iframes (getUserMedia rejects with NotAllowedError); `microphone=(self)` allows same-origin only, not cross-origin iframes. — [MDN Permissions-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy)

### Inferences
- For Posthumous: if nonce CSP is used, every route that renders subject content must be dynamic. Check whether any page relies on ISR or PPR (the repo's CDN caching work). The trade-off is between nonce strictness and caching; SRI is the static alternative but is experimental.
- Permissions-Policy should be `microphone=(self)` (not `()`), `camera=()`, `geolocation=()`, `payment=()`, `usb=()`, and `interest-cohort=()` if still relevant. Verify that no third-party embed gets the mic.
- Trusted Types, COOP/COEP and rate-limit design were not researched; they are gaps, not recommendations here.

### Gaps
- Trusted Types (W3C / web.dev), COOP/COEP cross-origin isolation trade-offs, and HSTS preload guidance not fetched.
- Rate-limit design for auth endpoints (OWASP guidance, sliding windows, per-account vs per-IP) not fetched.
- Vercel-specific header configuration docs not fetched.

## 7. Acceptance criteria candidates for Posthumous CI gates

### Takeaway
The criteria below are grounded in the sources above where cited. Items marked UNVERIFIED need primary-source confirmation before becoming gates.

### Cited Findings
- Reauthentication: sensitive action requires fresh re-auth within 2 hours (GitHub) or within a value no greater than NIST AAL2's 24h overall and 1h inactivity limits — [GitHub sudo mode](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode); [NIST AAL](https://pages.nist.gov/800-63-4/sp800-63b/aal)
- Phishing-resistant authenticator offered at AAL2 — [NIST AAL](https://pages.nist.gov/800-63-4/sp800-63b/aal)
- CSP: no `'unsafe-inline'` in script-src; nonce per request on every subject-content route — [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy)
- Permissions-Policy header present with `microphone=(self)` on talk routes and `microphone=()` elsewhere — [MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy)
- Target size: all pointer targets ≥24x24 CSS px or spaced per 2.5.8 — [W3C 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)
- Focus not obscured by sticky chrome (2.4.11) — [W3C What's New](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)
- Automated axe run in both light and dark themes, zero serious or critical violations — supported by the coverage limits in [Deque](https://www.deque.com/blog/automated-testing-study-identifies-57-percent-of-digital-accessibility-issues) (vendor)

### Inferences
Candidate CI gates, with status:
1. Step-up window test: a sensitive action after 2h+ idle returns a re-auth challenge, and the timer resets on each sensitive action. (Derived from GitHub; testable in integration.)
2. Passkey or security-key option present on the step-up screen when the account has one. (NIST AAL2.)
3. CSP header on all subject routes contains a per-request nonce, no `unsafe-inline` in script-src, and `frame-ancestors 'none'`. (Next.js guide.)
4. Permissions-Policy `microphone=(self)` on talk routes; `microphone=()` on marketing, auth and legal pages. (MDN.)
5. Axe in both themes, plus a contrast check of design tokens at 4.5:1 and 3:1 for UI. (WCAG 1.4.3, 1.4.11; UNVERIFIED thresholds for focus ring contrast.)
6. Target-size check via axe `target-size` in the Playwright UX gate. (2.5.8.)
7. Manual checklist (not automatable): 3.3.8 cognitive test alternative, 2.5.7 drag alternative, 3.2.6 consistent help.
8. Legal pages: EN and VI pages each list the same sections; every sub-processor named; retention table present; voice category disclosed. (Internal parity check; no external source.)
9. Locale switch preserves route and form state (E2E test). (UNVERIFIED pattern; no source collected.)
10. VI diacritics do not clip at the configured line-height (visual snapshot). (UNVERIFIED; no source.)

### Gaps
- Items 8 to 10 need primary sources before they are presented as standards-based.
- No source collected for passkey UX patterns (FIDO Alliance, W3C WebAuthn Level 3).

## Cross-cutting conflicts and cautions
- NIST: the Okta whitepaper (search snippet, https://okta.com/sites/default/files/2024-08/Okta_and_NIST_800-63B.pdf) cites 12h AAL2 reauthentication and 30-minute inactivity. These match the older SP 800-63B, not the final 800-63B-4 fetched here (24h overall, 1h inactivity SHOULD). Use the final NIST figures.
- GitHub: the Enterprise Server 3.19 page states 2h; the GitHub.com page confirmed 2h. Do not extrapolate Enterprise figures to GitHub.com.
- Deque figures are vendor-produced; treat as indicative.
- Children's code: status as of 2026-12-07 unconfirmed; check the OAIC register directly.
