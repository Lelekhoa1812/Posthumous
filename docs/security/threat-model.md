# Threat model

- Spec: BUILD.md §10 "Threat model and required defenses", §11
- Scope: staging synthetic pilot on Vercel `cle1`, Neon Postgres and object storage (us-east-2), Upstash Redis, MongoDB Atlas, Neon Auth, LLM providers through the key-pool router.
- Status column: `VERIFIED` = negative test exists and passes; `IMPLEMENTED` = control exists, test pending; `PLANNED`; `BLOCKED` = external prerequisite.

## Assets

1. Subject archive: original media, transcripts, segments, claims, style profiles.
2. Authority records: consent events, grants, authority cases, memberships.
3. Viewer sessions and turns.
4. Provider API keys (about 30 keys across 8 providers) and service credentials.
5. Audit chain integrity.

## Trust boundaries

Browser → Vercel Function (session cookie, CSRF) → Postgres (RLS roles) / object storage (signed URLs) / Redis (router health only) / Mongo (metadata only) / LLM providers (data-only prompts, no tools).

## Threats and controls

| # | Threat | Control | Negative test | Status |
|---|---|---|---|---|
| T1 | IDOR, cross-tenant read or write | Forced RLS on every table; `SET LOCAL ROLE` to NOBYPASSRLS roles; composite `(workspace_id, id)` FKs; uuid validation of scope values | `packages/db/test/integration/rls.test.ts`: other tenant sees zero rows, insert rejected, update affects zero rows, outsider sees nothing | VERIFIED (12 tests) |
| T2 | Revoked viewer keeps access through a lingering audience row | `app.can_see` requires live workspace membership (migration 0007) | rls.test.ts "revoking workspace membership removes access" | VERIFIED |
| T3 | Job escapes its scope | `posthumous_worker` policies on `app.job_workspace_id()`/`app.job_subject_id()`; `bump_policy_epoch` refuses out-of-scope subjects | rls.test.ts "confines a job", "cannot bump the policy epoch" | VERIFIED |
| T4 | Audit tampering | Append-only triggers (owner included); per-workspace SHA-256 chain | rls.test.ts "rejects audit updates and deletes" | VERIFIED |
| T5 | Stale access after revoke | `policy_epoch` on subject and workspace, bumped in the same transaction as every security change, outbox event; sessions and jobs compare the epoch before delivery | Epoch bump test VERIFIED; session cancellation race test pending (B05) | IMPLEMENTED |
| T6 | Malicious upload, zip bomb, parser exploit | Quarantine prefix; no malware scanner available on Vercel, so assets never leave `QUARANTINED` automatically; size caps; no archive expansion on Vercel | Crafted fixtures (B02) | BLOCKED (external scanner) |
| T7 | Prompt injection through archive content | Data-only prompts; no tools on any model call; strict output schemas; evidence ids validated against the retrieved set | Adversarial corpus (B05) | PLANNED |
| T8 | Provider key leakage | Keys only in env; fingerprint (12 hex of SHA-256) in Redis and telemetry; redaction of known prefixes and loaded literals in every error; secret scan before every commit | Router redaction unit tests; pre-commit scan | IMPLEMENTED |
| T9 | Data leakage to logs or telemetry | Mongo validators reject unknown fields (no prompt or transcript fields); metadata-only `model_runs` | Telemetry validator test | IMPLEMENTED |
| T10 | Account takeover | Neon Auth sessions; no MFA available (ADR 0003); email one-time-code step-up for privileged actions; dual approval for activation | Step-up tests (B01) | IMPLEMENTED (partial), MFA BLOCKED |
| T11 | Malicious insider or self-approval | Authority cases need 2 approvals, approver ≠ requester; trust-operator actions audited | B01 tests | PLANNED |
| T12 | Resource exhaustion and provider quota burn | Router pacing, dispatch caps, fail-closed acquire; per-viewer turn rate limit; quota ledger reservations | Router concurrency test; rate limit tests | IMPLEMENTED (router), PLANNED (ledger) |
| T13 | Signed URL leakage | GET URLs ≤ 60 s; sensitive streams proxied when revocation must be immediate; URLs never logged | Storage expiry test | IMPLEMENTED |
| T14 | Vendor or worker callback forgery | HMAC signature, timestamp window, replay table, known job id | B02/B03 tests | PLANNED |
| T15 | Backup resurrection of erased data | `deletion_ledger` replayed after restore before serving | B08 restore test | PLANNED |
| T16 | Synthetic impersonation | Avatar off (`feature_blocked`). Voice (ADR 0007): terms confirmation recorded as `voice_replica` consent, AI label on every playback, cloned voice speaks only verified answer text and fixed previews, no arbitrary-text endpoint, deletion on revoke | Core ABAC tests; voice service tests (B06) | IMPLEMENTED (avatar), PLANNED (voice) |
| T18 | Speech provider key exposure in the browser | Batch STT/TTS server-side only; live STT uses single-use tokens minted per session | Voice route tests (B06) | PLANNED |
| T17 | Open Mongo network access | Scoped `readWrite` user on one database; strong generated password; no subject content stored | Atlas scope check (other databases denied) | VERIFIED (manual, 2026-12-01) |

## Residual risks

- No MFA (Neon Auth). Production activation BLOCKED.
- MongoDB network open to `0.0.0.0/0` (owner decision; no static egress IPs).
- Signed URLs already issued stay valid until expiry (≤ 60 s).
- No malware scanning on the platform; uploads stay quarantined until an external worker exists.
- Shared Neon Auth SMTP is development-only.
- Free-tier model providers may retain prompts (owner decision, ADR 0006). Only the fictional fixture subject is in staging; paid no-retention contracts are required before real subjects.
- R-07 (ADR 0007): STT pools six free ElevenLabs accounts, which breaches the provider's multiple-accounts clause (owner decision). Suspension pauses STT; cloned voices never live on pooled accounts.
- R-08 (ADR 0007): any voice may be cloned, including a deceased person's, on the user's terms confirmation (owner decision).
- R-09 (ADR 0008): a false death claim lets an owner open a memorial and a voice for a living person. Controls: owner-only one-time audited attestation, authority case to contest, two kill switches, AI label. Production activation stays blocked without a death verification service.
- R-10 (ADR 0008): attestation and posthumous opening do not require step-up until B01.4 ships.
- R-11 (ADR 0007 amendment 1): the terms modal does not mention that Fish Audio may use uploaded audio under its terms (owner decision).
- R-12 (ADR 0007 amendment 1): Fish clones live on pooled free Fish accounts. If an account is suspended its voices are lost. Accepted samples stay in our storage, so a voice can be rebuilt on another key or on ElevenLabs.
- R-13 (ADR 0011): Preview still shares Upstash Redis, the Neon object storage bucket, MongoDB cluster credentials, Neon Auth endpoint, and provider API keys with production. Code guards (`STORE_SCOPE`, Mongo DB name, Redis key namespace, storage prefix) limit accidental cross-write but do not block a malicious Preview function with shared credentials. **Open** until each store has preview-only credentials on the Preview target (see `docs/ops/preview-isolation.md`).
- Neon Auth issues sessions before email verification (observed). Privileged actions need the email one-time-code step-up (B01.4).
- 2026-12-01: three CLI deployments uploaded the repository `.env` (all keys, including the Neon API token and Atlas admin login) to Vercel deployment source in the owner's team. Deleted within 1–4 minutes; never built or served. Owner decision: no rotation during the proof-of-concept phase. `.vercelignore` now excludes `.env*`, tool profiles and research; rotate every key before real subjects or production activation.
