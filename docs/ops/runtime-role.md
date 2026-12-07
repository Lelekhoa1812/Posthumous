# NOBYPASSRLS Runtime Role Runbook (`posthumous_runtime`)

## Purpose

By default, Neon's project owner role (`neondb_owner`) carries `BYPASSRLS` and owns every schema, table, and `SECURITY DEFINER` function. Although Posthumous enforces Invariant 1 in application code (`withActor` sets `SET LOCAL ROLE posthumous_app` and `withJob` sets `SET LOCAL ROLE posthumous_worker`), connecting the production runtime pool as a `BYPASSRLS` owner means any bug that accidentally executes a query outside `withActor`/`withJob` (or via `withOwner`) would silently bypass Row-Level Security and retain DDL privileges.

This runbook replaces the runtime connection user with a dedicated **`posthumous_runtime`** login role that:

- Has `LOGIN NOBYPASSRLS NOINHERIT` and **zero** DDL, schema-create, or table-owner privileges.
- Holds **only** `SET` membership in `posthumous_app` and `posthumous_worker` (`WITH SET TRUE, INHERIT FALSE`).
- Cannot read or write any application table directly without first calling `SET LOCAL ROLE posthumous_app` or `SET LOCAL ROLE posthumous_worker` inside a transaction (because `NOINHERIT` + `INHERIT FALSE` grants zero direct privileges on `public.*` or `app.*`).
- Still passes `GET /api/ready` (`apps/web/src/lib/ready.ts` executes `appPool().query("select 1")`, which requires only `CONNECT` on the database).

---

## 1. Provision `posthumous_runtime` in Neon (Direct Owner Connection)

Run these statements on the **direct (non-pooled) owner connection** for each target Neon branch (validate on `test` first, then `production`).

> Generate a strong random password (at least 32 bytes of entropy) in your password manager or via `openssl rand -base64 36`. Never commit, log, or paste the password into repo files or tickets.

```sql
-- 1. Create the dedicated NOBYPASSRLS runtime login role (idempotent check).
--    If creating via the Neon Console / API, ensure it is NOT given neon_superuser.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'posthumous_runtime') then
    create role posthumous_runtime
      login
      nobypassrls
      noinherit
      nosuperuser
      nocreatedb
      nocreaterole
      noreplication
      password '<REPLACE_WITH_32_BYTE_RANDOM_PASSWORD>';
  end if;
end $$;

-- 2. Allow connecting to the database, and strictly revoke public DDL/table privileges.
grant connect on database neondb to posthumous_runtime;
revoke create on schema public from posthumous_runtime;
revoke all on all tables in schema public from posthumous_runtime;
revoke all on all sequences in schema public from posthumous_runtime;
revoke all on all functions in schema public from posthumous_runtime;
revoke all on schema app from posthumous_runtime;
revoke all on all functions in schema app from posthumous_runtime;

-- 3. Grant SET-only membership in the two runtime RLS roles (INHERIT FALSE so direct
--    unscoped queries on the pool fail closed with permission denied).
grant posthumous_app to posthumous_runtime with set true, inherit false;
grant posthumous_worker to posthumous_runtime with set true, inherit false;

-- 4. Lock down statement/lock timeouts on the runtime role (defense in depth).
alter role posthumous_runtime set statement_timeout = '15s';
alter role posthumous_runtime set lock_timeout = '5s';
alter role posthumous_runtime set idle_in_transaction_session_timeout = '30s';
```

### Verify Role Attributes & Least Privilege (as Owner)

```sql
select
  rolname,
  rolcanlogin,
  rolsuper,
  rolcreatedb,
  rolcreaterole,
  rolinherit,
  rolbypassrls
from pg_roles
where rolname in ('posthumous_runtime', 'posthumous_app', 'posthumous_worker')
order by rolname;
```

Expected output:

| `rolname` | `rolcanlogin` | `rolsuper` | `rolcreatedb` | `rolcreaterole` | `rolinherit` | `rolbypassrls` |
|---|---|---|---|---|---|---|
| `posthumous_app` | `f` | `f` | `f` | `f` | `f` | `f` |
| `posthumous_runtime` | `t` | `f` | `f` | `f` | `f` | `f` |
| `posthumous_worker` | `f` | `f` | `f` | `f` | `f` | `f` |

Verify role memberships:

```sql
select
  r.rolname as granted_role,
  m.rolname as member_role,
  am.inherit_option,
  am.set_option
from pg_auth_members am
join pg_roles r on r.oid = am.roleid
join pg_roles m on m.oid = am.member
where m.rolname = 'posthumous_runtime'
order by r.rolname;
```

Expected: **only** `posthumous_app` and `posthumous_worker`, both with `inherit_option = false` and `set_option = true`.

### Smoke-Test `posthumous_runtime` Connection Directly

Using `psql` with the pooled `posthumous_runtime` connection string (`sslmode=verify-full`):

```sql
-- 1. Readiness probe (mirrors apps/web/src/lib/ready.ts -> appPool().query("select 1"))
select 1;
-- Expected: 1

-- 2. Direct unscoped table read MUST FAIL (NOINHERIT + zero direct grants)
select count(*) from public.subjects;
-- Expected: ERROR: permission denied for table subjects

-- 3. Direct DDL MUST FAIL
create table public._should_fail (id int);
-- Expected: ERROR: permission denied for schema public

-- 4. withActor path works under forced RLS (returns 0 rows with no account_id)
begin;
  set local role posthumous_app;
  select count(*) from public.subjects;
rollback;
-- Expected: 0

-- 5. withJob path works under forced RLS
begin;
  set local role posthumous_worker;
  select set_config('app.job_workspace_id', '00000000-0000-0000-0000-000000000000', true);
  select count(*) from public.subjects;
rollback;
-- Expected: 0
```

---

## 2. Environment Variable Split (Vercel vs. Migrations / Ops)

Separate runtime credentials from migration/operator credentials so Vercel serverless functions never hold owner credentials:

| Variable | Role | Endpoint | Where Configured | Purpose |
|---|---|---|---|---|
| `NEON_POSTGRES_URL` | `posthumous_runtime` (`NOBYPASSRLS`) | Pooled (`-pooler`) with `sslmode=verify-full` | Vercel Production & Preview runtime | All request traffic (`withActor`, `withAnonymous`, `resolveAccount`), background jobs (`withJob`), and `/api/ready` (`appPool().query("select 1")`). |
| `NEON_POSTGRES_OWNER_URL` | `neondb_owner` (`BYPASSRLS`) | Direct (non-pooled) with `sslmode=verify-full` | CI/CD migration job & operator vault ONLY (never Vercel runtime) | Running `pnpm db:migrate` (`NEON_POSTGRES_URL="$NEON_POSTGRES_OWNER_URL" pnpm db:migrate`), seeding, and break-glass operator scripts (`withOwner`). |
| `NEON_POSTGRES_URL_DIRECT` | Unset in Vercel runtime | Direct (non-pooled) | Local dev / migration runner only | Optional fallback for `packages/db/src/migrate.ts`; must NOT be set on Vercel runtime environments. |

> **Important:** `packages/db/src/migrate.ts` resolves the migration URL from `NEON_POSTGRES_URL_DIRECT || NEON_POSTGRES_URL` and strips `-pooler` to take a session advisory lock. When running migrations from CI or an operator shell, invoke:
> ```bash
> NEON_POSTGRES_URL="$NEON_POSTGRES_OWNER_URL" NEON_POSTGRES_URL_DIRECT="$NEON_POSTGRES_OWNER_URL" pnpm db:migrate
> ```
> Never run `pnpm db:migrate` with the `posthumous_runtime` URL — it will fail immediately on DDL/schema privileges by design.

### Cutover Procedure (Zero Downtime)

1. Provision `posthumous_runtime` on the Neon `test` branch first and run the full integration suite against `test` using `NEON_POSTGRES_URL_TEST` pointing to `posthumous_runtime` for runtime verification (note: tests that call `migrate()` or `withOwner()` for fixture teardown still need an owner URL in CI; test runtime paths explicitly with a `posthumous_runtime` pool).
2. Provision `posthumous_runtime` on Neon `production` using the SQL in Section 1 and run the 5 smoke-test queries.
3. Update `NEON_POSTGRES_URL` in Vercel **Production** (and **Preview** if using a dedicated preview branch) to the pooled `posthumous_runtime` connection string (`sslmode=verify-full`).
4. Confirm `NEON_POSTGRES_OWNER_URL` and `NEON_POSTGRES_URL_DIRECT` are **absent** from Vercel runtime environment variables.
5. Trigger a fresh Vercel production deployment (or redeploy current production commit) so all warm pools recycle onto `posthumous_runtime`.

---

## 3. Post-Cutover Verification (`apps/web/src/lib/ready.ts` & Live Flows)

1. **Readiness probe (`GET /api/ready`):**
   - `apps/web/src/lib/ready.ts` runs `checkPostgres()` via `appPool().query("select 1")`.
   - Verify HTTP `200` with `{"status":"ok","checks":{"postgres":{"ok":true,...},...}}`.
2. **Database connection audit (as Owner):**
   ```sql
   select usename, application_name, count(*)
   from pg_stat_activity
   where datname = 'neondb'
   group by usename, application_name
   order by count(*) desc;
   ```
   Confirm live Vercel traffic connects as `posthumous_runtime`, with zero `neondb_owner` sessions from web/cron traffic.
3. **Critical functional checks on Production:**
   - Sign in (`resolveAccount` → `set local role posthumous_app` → `app.upsert_account`).
   - Open a memorial Talk room (`withActor` → `snapshots`, `persona_versions`, `retrieval_units`, `claim_evidence`, `asset_versions`).
   - Trigger `/api/cron/lease-sweep` (verified `CRON_SECRET`) → `withJob` (`posthumous_worker`) sweeps without permission errors.
   - Export download (`POST /api/v1/memorials/:subjectId/exports/:exportId/download`) succeeds with `200` and `GET` returns `405`.

---

## 4. Rollback Procedure

If any unexpected `permission denied` error surfaces on a legitimate runtime code path after cutover:

1. **Immediate mitigation (< 2 minutes):**
   - In Vercel Production Environment Variables, restore `NEON_POSTGRES_URL` to the previous pooled connection string (stored in the operator secret vault) and redeploy the active production deployment.
   - Verify `GET /api/ready` returns `200` and the failing route recovers.
2. **Root-cause fix (never grant `BYPASSRLS` or `neondb_owner` to `posthumous_runtime`):**
   - Inspect server logs for the failing Postgres SQLSTATE (`42501`) and identify which query ran outside `withActor`/`withJob` or lacked a grant on `posthumous_app`/`posthumous_worker`.
   - Fix the missing `withActor`/`withJob` wrapper or add a forward-only migration granting the exact least-privilege permission to `posthumous_app` or `posthumous_worker`.
   - Re-verify on Neon `test` and re-execute Section 2 cutover.
3. **Credential rotation:**
   - Rotate `posthumous_runtime`'s password periodically (or immediately if leaked) via `alter role posthumous_runtime password '<NEW_PASSWORD>';`, update `NEON_POSTGRES_URL` in Vercel, and redeploy.
