# Neon PITR Restore Proofs (`B08` / `B09` / Runbook RB-1)

Append-only record of verified non-destructive Neon Point-in-Time Recovery (PITR) restore drills executed with `scripts/ops/restore-drill.mjs` (`pnpm ops:restore-drill`).

## 2026-12-06 — Neon `test` branch (LIVE PASS)

Command:
```bash
node scripts/ops/restore-drill.mjs --project-id round-union-88206995 --parent test --minutes-ago 5 --format md
```

| Field | Value |
|---|---|
| Mode | `live` |
| Overall status | **PASS** |
| Executed at (UTC) | `2026-12-06T00:01:43.935Z` |
| Duration | `6963 ms` |
| Parent branch | `test` |
| PITR target (UTC) | `2026-12-05T23:56:43Z` |
| Ephemeral branch | `pitr-drill-20261206T000143Z` |
| Ephemeral cleanup | `DELETED` (`Ephemeral branch pitr-drill-20261206T000143Z deleted`) |

### Verification Assertions

| # | Check | Status | Detail |
|---|---|---|---|
| 1 | `schema_migrations` | **PASS** | `40/40` applied; latest=`0041_retrieval_units_trgm_scope.sql`; `0` checksum mismatches |
| 2 | `forced_rls` | **PASS** | `60/60` public tables enforce `ENABLE` + `FORCE` RLS |
| 3 | `no_active_sessions_on_deleted_subjects` | **PASS** | `0` `ACTIVE` sessions across `3` `DELETED` subject(s) |
| 4 | `deletion_ledger_integrity` | **PASS** | `3/3` `COMPLETED` erasure request(s) backed by `deletion_ledger` (`3` ledger row(s)) |
| 5 | `roles_nobypassrls` | **PASS** | `posthumous_app` (`rolbypassrls=false`), `posthumous_worker` (`rolbypassrls=false`) |

> **Threat T15 note:** In a real PITR recovery, compare production `public.deletion_ledger` against the restored branch and replay any erasures recorded after the PITR timestamp before promoting traffic.

## 2026-12-06 — Neon `production` branch (LIVE PASS, owner-approved)

Command:
```bash
node scripts/ops/restore-drill.mjs --project-id round-union-88206995 --parent production --minutes-ago 1 --format md
```

| Field | Value |
|---|---|
| Mode | `live` |
| Overall status | **PASS** |
| Executed at (UTC) | `2026-12-06T06:06:55.440Z` |
| Duration | `5560 ms` |
| Parent branch | `production` |
| PITR target (UTC) | `2026-12-06T06:05:55Z` |
| Ephemeral branch | `pitr-drill-20261206T060655Z` |
| Ephemeral cleanup | `DELETED` (`Ephemeral branch pitr-drill-20261206T060655Z deleted`) |

### Verification Assertions

| # | Check | Status | Detail |
|---|---|---|---|
| 1 | `schema_migrations` | **PASS** | `43/43` applied; latest=`0044_retryable_erasure_requests.sql`; `0` checksum mismatches |
| 2 | `forced_rls` | **PASS** | `60/60` public tables enforce `ENABLE` + `FORCE` RLS |
| 3 | `no_active_sessions_on_deleted_subjects` | **PASS** | `0` `ACTIVE` sessions across `0` `DELETED` subject(s) |
| 4 | `deletion_ledger_integrity` | **PASS** | `0/0` `COMPLETED` erasure request(s) backed by `deletion_ledger` (`0` ledger row(s)) |
| 5 | `roles_nobypassrls` | **PASS** | `posthumous_app` (`rolbypassrls=false`), `posthumous_worker` (`rolbypassrls=false`) |

> Note: An earlier `--minutes-ago 5` run at `06:06:08Z` (targeting `06:01:08Z`, 4 minutes prior to applying `0043`/`0044`) restored cleanly to `0042` (`41/43`, `0` checksum mismatches, `60/60` RLS, `rolbypassrls=false`, ephemeral branch `pitr-drill-20261206T060608Z` deleted), confirming real temporal PITR rewind on `production`.
