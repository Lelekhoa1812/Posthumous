-- 0001 foundation: extensions, runtime roles, request-scope helpers.
--
-- The connection role (owner) has BYPASSRLS on Neon, so application traffic never runs as it. Every request
-- transaction executes `SET LOCAL ROLE posthumous_app` (or posthumous_worker for durable jobs) and sets the
-- verified scope with set_config(..., true). Both roles are NOBYPASSRLS, so row-level security applies.

create extension if not exists vector;
create extension if not exists pg_trgm;
create extension if not exists unaccent;
create extension if not exists pgcrypto;
create extension if not exists citext;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'posthumous_app') then
    create role posthumous_app nologin nobypassrls noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'posthumous_worker') then
    create role posthumous_worker nologin nobypassrls noinherit;
  end if;
end $$;

grant posthumous_app to current_user with set true, inherit false;
grant posthumous_worker to current_user with set true, inherit false;

create schema if not exists app;
grant usage on schema app to posthumous_app, posthumous_worker;
grant usage on schema public to posthumous_app, posthumous_worker;

-- Verified actor for this transaction (set by the server from the session, never from request JSON).
create or replace function app.current_account_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.account_id', true), '')::uuid
$$;

-- Job scope for posthumous_worker transactions.
create or replace function app.job_workspace_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.job_workspace_id', true), '')::uuid
$$;

create or replace function app.job_subject_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.job_subject_id', true), '')::uuid
$$;

-- Normalisation used by full-text and trigram search; keeps Vietnamese diacritics searchable without them.
create or replace function app.search_norm(t text) returns text
language sql immutable parallel safe as $$
  select lower(public.unaccent('public.unaccent'::regdictionary, coalesce(t, '')))
$$;

create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
