# ADR 0012: Passkey or security key as a second factor

- Status: Accepted (2026-12-07), option B chosen by the owner. Implementation: migrations `0050`–`0053`, `packages/services/src/passkeys.ts`, routes under `/api/v1/passkeys` and `/api/v1/step-up/passkey`, and `/app/security`.
- Decisions taken by the ADR's recommendations, to confirm: passkey is an extra option and the email code stays as fallback (decision 2); attestation `none` (decision 4); RP ID and origins come from `WEBAUTHN_RP_ID` and `WEBAUTHN_ORIGINS`. Production stays unavailable (fail closed) until those are set (decision 3).
- Spec: BUILD.md §3 (identity), ADR 0003 (Neon Auth, known gap 1: no MFA), `docs/ops/release-readiness.md` §5 P0 "no real second factor"
- Mission: `docs/quality/mission-v6.md` item P1

## Context

Privileged actions (activation approval, erasure, export, role grants, trust-operator actions) use an emailed six-digit code with a 10-minute grant (`packages/services/src/step-up.ts`, migration `0037`, session binding in `0042`). Email OTP is a possession factor only when the mailbox itself is protected, and the code arrives through the same SMTP channel that is still development-only (ADR 0003 gap 2). Production activation stays blocked until a real second factor exists (ADR 0003 gap 1).

Verified 2026-12-07 on Neon's documentation (Supported plugins, last updated 2 Nov 2026): Managed Better Auth supports Admin, Email OTP, JWT, Magic Link, OAuth Provider, Organization (partial), OpenAPI and Phone Number. **Passkey is not on that list.** Customers cannot install Better Auth plugins directly. The Managed Better Auth roadmap was not checked in this pass and may show a plan.

Upstream Better Auth ships a passkey plugin (`@better-auth/passkey`, built on SimpleWebAuthn). The repository has no WebAuthn code and no WebAuthn library in its dependencies today.

## Options

**A. Wait for Neon.** Keep email OTP. Track the Managed Better Auth roadmap. Cost: no date, and the P0 stays open. Risk: public launch waits on a third party.

**B. App-side WebAuthn on top of Neon Auth (recommended if the roadmap has no date).** Add `@simplewebauthn/server` and `@simplewebauthn/browser`. Store credentials in the app database, not the `neon_auth` schema.
- Migration (new, forward-only): `webauthn_credentials` (workspace-independent, account-scoped: `account_id`, `credential_id` unique, `public_key`, `counter`, `transports`, `aaguid`, `created_at`, `last_used_at`, `revoked_at`) and `webauthn_challenges` (short-lived, consumed once, bound to account and purpose).
- RLS: account reads only its own rows; writes only through `security definer` functions; no direct `posthumous_app` update of the counter.
- Step-up: a passkey assertion creates the same `step_up_grants` row as the email code, with the same session fingerprint binding. `assertStepUpFresh` is unchanged. Enrolment and removal bump `policy_epoch` in the same transaction (Invariant 3).
- RP ID and origin pinned per environment from config. Reject any origin not on the allow-list.
- Attestation `none` (no device metadata collected). This keeps the privacy posture and avoids AAGUID tracking.
- User verification required. Passkey step-up does not replace the email code until the owner decides so.

**C. Replace Neon Auth.** Out of scope for this ADR. It would reopen ADR 0003 and move the session model.

## Recommendation

Option B, if the Managed Better Auth roadmap shows no passkey date within the next release window. Keep the email code as the fallback, so a user without a passkey is never locked out of step-up. Revisit option A if Neon ships the plugin before B is implemented.

## Owner decisions (decision 1 is recorded; 2 to 4 are open for confirmation)

1. Choose A, B or C. (Recommendation: B, unless the roadmap shows a date.)
2. Should the passkey replace the email code for step-up, or stay as an extra option? (Recommendation: extra option, with email as fallback.)
3. Confirm the RP ID and the production origin (for example `posthumous-seven.vercel.app` today, and the final custom domain).
4. Confirm attestation `none`, with no device metadata stored.

## Done check (from mission P1)

- Route test: step-up offers a passkey when one is enrolled, and falls back to email otherwise.
- Forward-only migration for the credential tables, `policy_epoch` bump, RLS test for cross-account reads.
- Live test on the test branch: enrol, assert, counter advance, revoke, and expired challenge refused.
- Release-readiness P0 row updated with the evidence.

## Consequences

Until a second factor ships, production activation stays BLOCKED (unchanged from ADR 0003). No code changes in this ADR.
