# ADR 0002: Data store roles and tenant isolation

- Status: Accepted (2026-12-01)
- Spec: BUILD.md §4, §10, §11

## Decision

| Store | Role | Canonical? |
|---|---|---|
| Neon Postgres 18 (pgvector, pg_trgm, unaccent) | All domain state, evidence, snapshots, audit, outbox, sessions | Yes |
| Neon object storage (S3-compatible, private bucket) | Original media, derivatives, exports | Yes, for bytes; rows in `blobs` are the index |
| Upstash Redis | Router health (cooldowns, pacing, retirement, demotion), cancellation generation, rate limits, quota reservations | No; loss only resets health |
| MongoDB Atlas M0 | Provider call telemetry, router events, import reports, eval artefacts | No; contains no subject content or PII |

### Postgres isolation

- The Neon owner role has `BYPASSRLS`. Request code never runs as the owner. `withActor` and `withJob` open a transaction, `SET LOCAL ROLE posthumous_app` or `posthumous_worker` (both `NOBYPASSRLS`), and set `app.account_id` or `app.job_workspace_id`/`app.job_subject_id` transaction-locally.
- Every table has RLS enabled and forced. Workspace isolation is the first layer. Audience visibility (`app.can_see`) is the second layer on evidence tables: a viewer needs a live workspace membership, a live audience membership and `APPROVED` review state.
- Composite `(workspace_id, id)` foreign keys prevent cross-workspace references.
- `audit_events` (per-workspace SHA-256 hash chain) and `consent_events` are append-only by trigger, including for the owner role.
- Bootstrap operations that cannot run under member RLS (account upsert, workspace creation, invitation acceptance) are narrow `SECURITY DEFINER` functions.
- Integration tests run on a dedicated Neon branch (`test`), never on `production`.

### Object storage

- Neon object storage ignores bucket versioning (VersionId is null). Objects use immutable, unique keys and are never overwritten. The server computes and stores SHA-256.
- Multipart part checksums are not echoed, so completion uses `ListParts` ETags and a server-side streaming hash after completion.

### MongoDB

- The app uses a scoped database user with `readWrite` on database `posthumous` only. The auto-created Atlas admin user is not used by the application.
- Network access is open (`0.0.0.0/0`) by owner decision, because Vercel Functions have no static egress IPs on this plan. Credential strength and the scoped role are the controls. This is a residual risk.

## Consequences

- Redis outage degrades the router to "no shared health"; acquire fails closed (no dispatch without a reservation), so an outage stops model calls rather than overrunning provider limits.
- Mongo outage loses telemetry only; writes are fire-and-forget and never block a request.
