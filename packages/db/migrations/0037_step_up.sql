-- Email one-time-code step-up for privileged actions (mission B01.4 / X7).
-- The code is generated, emailed and checked by Neon Auth (email-OTP). This database never sees the code: it
-- keeps the challenge state (attempts, expiry, consumption) and the grant that privileged services check.
-- Every state change goes through security-definer functions; the app role has select only.

-- ---------- challenges ----------

create table step_up_challenges (
  id uuid primary key default uuidv7(),
  account_id uuid not null references accounts(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts int not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz,
  check (expires_at > created_at)
);
create index step_up_challenges_account on step_up_challenges (account_id, created_at desc);

-- ---------- grants ----------

create table step_up_grants (
  id uuid primary key default uuidv7(),
  account_id uuid not null references accounts(id),
  challenge_id uuid not null unique references step_up_challenges(id),
  verified_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > verified_at)
);
create index step_up_grants_account on step_up_grants (account_id, expires_at desc);

-- Rows are evidence of a verification: never updated or deleted by the app.
create or replace function app.step_up_rows_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'step-up rows are kept, not deleted' using errcode = 'check_violation';
  end if;
  if tg_table_name = 'step_up_grants' then
    raise exception 'a step-up grant is final' using errcode = 'check_violation';
  end if;
  if old.consumed_at is not null and new.consumed_at is distinct from old.consumed_at then
    raise exception 'a step-up challenge is consumed once' using errcode = 'check_violation';
  end if;
  if (new.id, new.account_id, new.created_at, new.expires_at) is distinct from (old.id, old.account_id, old.created_at, old.expires_at) then
    raise exception 'step-up challenge fields are fixed once issued' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function app.step_up_rows_guard() from public;
create trigger step_up_challenges_guard before update or delete on step_up_challenges
  for each row execute function app.step_up_rows_guard();
create trigger step_up_grants_guard before update or delete on step_up_grants
  for each row execute function app.step_up_rows_guard();

-- ---------- definer functions ----------

-- Issue a challenge for the verified account. At most 3 per 15 minutes. Earlier open challenges are closed, because
-- issuing a new email code replaces the old one at Neon Auth. Returns null when rate limited.
create or replace function app.open_step_up_challenge() returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); recent int; v_expires timestamptz;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  perform pg_advisory_xact_lock(hashtextextended('step_up:' || me::text, 0));
  select count(*) into recent from step_up_challenges
    where account_id = me and created_at > now() - interval '15 minutes';
  if recent >= 3 then return null; end if;
  update step_up_challenges set consumed_at = now() where account_id = me and consumed_at is null;
  insert into step_up_challenges (account_id, expires_at)
    values (me, now() + interval '10 minutes')
    returning expires_at into v_expires;
  return v_expires;
end $$;
revoke execute on function app.open_step_up_challenge() from public;
grant execute on function app.open_step_up_challenge() to posthumous_app;

-- Reserve one attempt on the newest open challenge before the code is checked, so a parallel burst cannot exceed the
-- limit. Returns no row when there is no open challenge. `r_locked` is true when all 5 attempts are used.
create or replace function app.begin_step_up_attempt()
returns table (r_challenge_id uuid, r_email text, r_attempts int, r_locked boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); c step_up_challenges%rowtype; v_email text;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  select * into c from step_up_challenges
    where account_id = me and consumed_at is null and expires_at > now()
    order by created_at desc limit 1 for update;
  if not found then return; end if;
  if c.attempts >= 5 then
    return query select c.id, null::text, c.attempts, true;
    return;
  end if;
  update step_up_challenges set attempts = attempts + 1 where id = c.id returning attempts into c.attempts;
  select email into v_email from accounts where id = me;
  return query select c.id, v_email, c.attempts, false;
end $$;
revoke execute on function app.begin_step_up_attempt() from public;
grant execute on function app.begin_step_up_attempt() to posthumous_app;

-- Called only after Neon Auth accepted the code. Consumes the challenge and records the grant.
create or replace function app.complete_step_up(p_challenge uuid, p_window_minutes int) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); c step_up_challenges%rowtype; v_expires timestamptz;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_window_minutes is null or p_window_minutes < 1 or p_window_minutes > 60 then
    raise exception 'step-up window out of range' using errcode = 'invalid_parameter_value';
  end if;
  select * into c from step_up_challenges where id = p_challenge and account_id = me for update;
  if not found or c.consumed_at is not null or c.expires_at <= now() or c.attempts > 5 then
    raise exception 'step-up code is not valid' using errcode = 'invalid_parameter_value';
  end if;
  update step_up_challenges set consumed_at = now() where id = c.id;
  insert into step_up_grants (account_id, challenge_id, verified_at, expires_at)
    values (me, c.id, now(), now() + make_interval(mins => p_window_minutes))
    returning expires_at into v_expires;
  return v_expires;
end $$;
revoke execute on function app.complete_step_up(uuid, int) from public;
grant execute on function app.complete_step_up(uuid, int) to posthumous_app;

-- ---------- grants and row-level security ----------

grant select on step_up_challenges to posthumous_app;
grant select on step_up_grants to posthumous_app;
grant select on step_up_challenges to posthumous_worker;
grant select on step_up_grants to posthumous_worker;

alter table step_up_challenges enable row level security;
alter table step_up_challenges force row level security;
alter table step_up_grants enable row level security;
alter table step_up_grants force row level security;

create policy app_select on step_up_challenges for select to posthumous_app
  using (account_id = app.current_account_id());
create policy app_insert on step_up_challenges for insert to posthumous_app
  with check (account_id = app.current_account_id());

create policy app_select on step_up_grants for select to posthumous_app
  using (account_id = app.current_account_id());
create policy app_insert on step_up_grants for insert to posthumous_app
  with check (account_id = app.current_account_id());
