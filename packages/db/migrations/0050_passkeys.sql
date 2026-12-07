-- 0050 passkeys (WebAuthn) as a second factor for step-up (ADR 0012, option B: app-side WebAuthn).
--
-- Neon's managed Better Auth does not offer a passkey plugin, so credentials live in this database. A passkey
-- assertion completes a step-up through the same grant table as the emailed code, so privileged services keep calling
-- `app.assert_step_up_fresh`-style checks unchanged (packages/services/src/step-up.ts).
--
-- Every write goes through a security-definer function. The app role reads its own credentials only.
-- Credential add and revoke bump policy_epoch for every subject the account is an active member of (Invariant 3).
-- Forward-only and idempotent.

-- ---------- credentials ----------

create table if not exists webauthn_credentials (
  id uuid primary key default uuidv7(),
  account_id uuid not null references accounts(id),
  credential_id bytea not null unique,
  public_key bytea not null,
  counter bigint not null default 0 check (counter >= 0),
  transports text[] not null default '{}',
  label text not null default 'Passkey' check (char_length(label) between 1 and 60),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists webauthn_credentials_account on webauthn_credentials (account_id) where revoked_at is null;

-- ---------- challenges (one use, short-lived, bound to an account, purpose and session) ----------

create table if not exists webauthn_challenges (
  id uuid primary key default uuidv7(),
  account_id uuid not null references accounts(id),
  purpose text not null check (purpose in ('REGISTER', 'ASSERT')),
  challenge text not null,
  session_fingerprint text check (session_fingerprint is null or session_fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  check (expires_at > created_at)
);
create index if not exists webauthn_challenges_account on webauthn_challenges (account_id, created_at desc);

alter table webauthn_credentials enable row level security;
alter table webauthn_challenges enable row level security;

revoke all on webauthn_credentials from public, posthumous_app;
revoke all on webauthn_challenges from public, posthumous_app;
grant select on webauthn_credentials to posthumous_app;

drop policy if exists app_select on webauthn_credentials;
create policy app_select on webauthn_credentials for select to posthumous_app
  using (account_id = app.current_account_id());

-- ---------- definer functions ----------

-- Opens a challenge for the verified account. At most 30 in 15 minutes. Returns null when rate limited.
create or replace function app.issue_webauthn_challenge(
  p_purpose text,
  p_challenge text,
  p_session_fingerprint text default null
) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); recent int; v_expires timestamptz;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_purpose not in ('REGISTER', 'ASSERT') then
    raise exception 'unknown passkey purpose' using errcode = 'invalid_parameter_value';
  end if;
  if p_challenge is null or char_length(p_challenge) < 16 or char_length(p_challenge) > 200 then
    raise exception 'invalid passkey challenge' using errcode = 'invalid_parameter_value';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('webauthn:' || me::text, 0));
  select count(*) into recent from webauthn_challenges
    where account_id = me and created_at > now() - interval '15 minutes';
  if recent >= 30 then return null; end if;
  insert into webauthn_challenges (account_id, purpose, challenge, session_fingerprint, expires_at)
    values (me, p_purpose, p_challenge, p_session_fingerprint, now() + interval '5 minutes')
    returning expires_at into v_expires;
  return v_expires;
end $$;
revoke execute on function app.issue_webauthn_challenge(text, text, text) from public;
grant execute on function app.issue_webauthn_challenge(text, text, text) to posthumous_app;

-- Consumes one open challenge. Returns the challenge string the verifier must match. Raises when it is unknown,
-- used, expired, for another purpose, or bound to another session.
create or replace function app.consume_webauthn_challenge(
  p_id uuid,
  p_purpose text,
  p_session_fingerprint text default null
) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); c webauthn_challenges%rowtype;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  select * into c from webauthn_challenges where id = p_id and account_id = me for update;
  if not found or c.consumed_at is not null or c.expires_at <= now() or c.purpose <> p_purpose then
    raise exception 'passkey challenge is not valid' using errcode = 'invalid_parameter_value';
  end if;
  if c.session_fingerprint is distinct from p_session_fingerprint then
    raise exception 'passkey session mismatch' using errcode = 'invalid_parameter_value';
  end if;
  update webauthn_challenges set consumed_at = now() where id = c.id;
  return c.challenge;
end $$;
revoke execute on function app.consume_webauthn_challenge(uuid, text, text) from public;
grant execute on function app.consume_webauthn_challenge(uuid, text, text) to posthumous_app;

-- Stores a verified registration. Bumps policy_epoch for every subject the account is an active member of.
create or replace function app.add_webauthn_credential(
  p_credential_id bytea,
  p_public_key bytea,
  p_transports text[],
  p_label text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); v_id uuid; s uuid;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  insert into webauthn_credentials (account_id, credential_id, public_key, transports, label)
    values (me, p_credential_id, p_public_key, coalesce(p_transports, '{}'), coalesce(nullif(trim(p_label), ''), 'Passkey'))
    returning id into v_id;
  for s in select distinct subject_id from memberships
    where account_id = me and status = 'ACTIVE' and subject_id is not null order by subject_id loop
    perform app._bump_epoch(s, 'passkey_added');
  end loop;
  return v_id;
end $$;
revoke execute on function app.add_webauthn_credential(bytea, bytea, text[], text) from public;
grant execute on function app.add_webauthn_credential(bytea, bytea, text[], text) to posthumous_app;

-- Records a successful assertion. The counter must rise, unless both the stored and the new counter are zero
-- (authenticators that never count). Returns false when the credential is not this account's active one or the
-- counter went backwards, which suggests a cloned authenticator.
create or replace function app.record_webauthn_use(p_credential_id bytea, p_new_counter bigint) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); n int;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_new_counter is null or p_new_counter < 0 then return false; end if;
  update webauthn_credentials set counter = p_new_counter, last_used_at = now()
    where credential_id = p_credential_id and account_id = me and revoked_at is null
      and (p_new_counter > counter or (p_new_counter = 0 and counter = 0));
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function app.record_webauthn_use(bytea, bigint) from public;
grant execute on function app.record_webauthn_use(bytea, bigint) to posthumous_app;

-- Revokes one of the account's active credentials. Bumps policy_epoch like adding one.
create or replace function app.revoke_webauthn_credential(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); n int; s uuid;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  update webauthn_credentials set revoked_at = now()
    where id = p_id and account_id = me and revoked_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'passkey not found' using errcode = 'no_data_found'; end if;
  for s in select distinct subject_id from memberships
    where account_id = me and status = 'ACTIVE' and subject_id is not null order by subject_id loop
    perform app._bump_epoch(s, 'passkey_revoked');
  end loop;
end $$;
revoke execute on function app.revoke_webauthn_credential(uuid) from public;
grant execute on function app.revoke_webauthn_credential(uuid) to posthumous_app;

-- Completes a step-up with a verified passkey assertion. Writes the same grant rows as the emailed code, bound to the
-- same session fingerprint, so assertStepUpFresh needs no change.
create or replace function app.complete_passkey_step_up(
  p_challenge_id uuid,
  p_window_minutes int,
  p_session_fingerprint text default null
) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); c webauthn_challenges%rowtype; v_challenge uuid; v_expires timestamptz;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_window_minutes is null or p_window_minutes < 1 or p_window_minutes > 60 then
    raise exception 'step-up window out of range' using errcode = 'invalid_parameter_value';
  end if;
  select * into c from webauthn_challenges where id = p_challenge_id and account_id = me for update;
  if not found or c.purpose <> 'ASSERT' or c.consumed_at is not null or c.expires_at <= now() then
    raise exception 'passkey challenge is not valid' using errcode = 'invalid_parameter_value';
  end if;
  if c.session_fingerprint is distinct from p_session_fingerprint then
    raise exception 'passkey session mismatch' using errcode = 'invalid_parameter_value';
  end if;
  update webauthn_challenges set consumed_at = now() where id = c.id;
  insert into step_up_challenges (account_id, expires_at, consumed_at, session_fingerprint)
    values (me, now() + interval '10 minutes', now(), p_session_fingerprint)
    returning id into v_challenge;
  insert into step_up_grants (account_id, challenge_id, verified_at, expires_at, session_fingerprint)
    values (me, v_challenge, now(), now() + make_interval(mins => p_window_minutes), p_session_fingerprint)
    returning expires_at into v_expires;
  return v_expires;
end $$;
revoke execute on function app.complete_passkey_step_up(uuid, int, text) from public;
grant execute on function app.complete_passkey_step_up(uuid, int, text) to posthumous_app;
