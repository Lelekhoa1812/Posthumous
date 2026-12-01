# ADR 0003: Identity with Neon Auth

- Status: Accepted (2026-12-01), owner decision
- Spec: BUILD.md §3, §10, §14 ("Identity verification … TBD")

## Decision

- Sign-in uses Neon Auth (managed Better Auth, `@neon/auth`). Users live in the `neon_auth` schema, managed by Neon. The app never runs Better Auth migrations.
- After server-side session verification, the app maps the Neon Auth user to `public.accounts` with `app.upsert_account(issuer, sub, email, name)`. The issuer is the Neon Auth base URL; the subject is the Neon Auth user id. All authorisation uses the app account id, never client-supplied identity.
- Roles, grants, audiences and lifecycle state are app data in Postgres, not identity-provider claims.

## Known gaps (residual risk)

1. **No MFA.** Neon Auth has no MFA today. Mitigation: privileged actions (activation approval, erasure, export, role grants, trust-operator actions) require a fresh email one-time-code step-up. Production activation stays BLOCKED until a verified second factor exists.
2. **Shared SMTP is for development only.** Production needs custom SMTP before real users.
3. **Identity proofing, death verification and executor verification** have no external service. The manual authority-case workflow requires two approvals and no self-approval. Real memorial activation is BLOCKED (BUILD.md §14).

## Consequences

The staging pilot runs only the fictional demo subject (owner decision "synthetic_pilot").
