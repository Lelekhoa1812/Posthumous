-- 0042 in-place erasure FAILED retry and session-bound email step-up (Wave 11B / B01.4 / B08).
--
-- 1. In-place erasure retry:
--    - app.claim_erasure_request(uuid) now claims both PENDING and FAILED requests (clearing any stale error_code),
--      so runErasureDag can retry a failed erasure run directly without manual database intervention.
--    - app.finalise_erasure_request(...) allows updating the deletion_ledger task from PENDING, RUNNING, or FAILED.
-- 2. Session-bound step-up (B01.4):
--    - Adds nullable session_fingerprint (64-hex SHA-256 digest of the Neon Auth session id; never a raw token or
--      cookie — Invariant 7) to step_up_challenges and step_up_grants.
--    - Updates app.step_up_rows_guard() to keep session_fingerprint immutable on issued challenges.
--    - Replaces app.open_step_up_challenge and app.complete_step_up with backwards-compatible optional
--      p_session_fingerprint text default null parameters so legacy 0-arg and 2-arg callers keep working.

-- ---------- Part 1: in-place erasure FAILED retry ----------

-- Claims a PENDING or FAILED erasure request (PENDING|FAILED -> RUNNING) and returns its scope so the worker can bind withJob.
create or replace function app.claim_erasure_request(p_request_id uuid)
returns table (workspace_id uuid, subject_id uuid, scope text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_job_ws uuid := app.job_workspace_id();
  v_zero_ws constant uuid := '00000000-0000-0000-0000-000000000000'::uuid;
begin
  if v_job_ws is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  return query
    update public.erasure_requests er
    set state = 'RUNNING',
        started_at = coalesce(er.started_at, now()),
        error_code = null
    where er.id = p_request_id
      and er.state in ('PENDING', 'FAILED')
      and (v_job_ws = v_zero_ws or er.workspace_id = v_job_ws)
    returning er.workspace_id, er.subject_id, er.scope;
end $$;

-- Finalises an erasure request once all upstream tasks have succeeded:
-- writes an immutable non-content deletion_ledger row (counts only), transitions subject DELETION_PENDING -> DELETED
-- through subjects_guard, bumps policy_epoch, and marks the erasure request COMPLETED.
create or replace function app.finalise_erasure_request(
  p_request_id uuid,
  p_subject_id uuid,
  p_deleted_objects int,
  p_deleted_replicas int
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job_ws uuid := app.job_workspace_id();
  v_job_subj uuid := app.job_subject_id();
  v_req public.erasure_requests%rowtype;
  v_epoch bigint;
begin
  if v_job_ws is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  if p_deleted_objects is null or p_deleted_objects < 0
     or p_deleted_replicas is null or p_deleted_replicas < 0 then
    raise exception 'deletion counts must be non-negative' using errcode = 'invalid_parameter_value';
  end if;

  select * into v_req
  from public.erasure_requests er
  where er.id = p_request_id
    and er.subject_id = p_subject_id
  for update;

  if not found then
    raise exception 'erasure request not found' using errcode = 'no_data_found';
  end if;
  if v_req.workspace_id <> v_job_ws or (v_job_subj is not null and v_job_subj <> p_subject_id) then
    raise exception 'worker scope mismatch' using errcode = 'insufficient_privilege';
  end if;
  if v_req.state <> 'RUNNING' then
    raise exception 'erasure request is not running' using errcode = 'check_violation';
  end if;

  -- Fail closed: every upstream stage must be COMPLETED before finalisation.
  if exists (
    select 1 from public.erasure_tasks t
    where t.erasure_request_id = p_request_id
      and t.target_type <> 'deletion_ledger'
      and t.state <> 'COMPLETED'
  ) then
    raise exception 'cannot finalise erasure with incomplete upstream tasks' using errcode = 'check_violation';
  end if;

  insert into public.deletion_ledger (
    workspace_id, subject_id, target_type, target_id,
    erasure_request_id, deleted_objects, deleted_replicas
  ) values (
    v_req.workspace_id, p_subject_id, 'SUBJECT', p_subject_id,
    p_request_id, p_deleted_objects, p_deleted_replicas
  )
  on conflict (target_type, target_id) do nothing;

  update public.erasure_tasks t
  set state = 'COMPLETED',
      error_code = null,
      attempts = t.attempts + 1,
      updated_at = now(),
      completed_at = now()
  where t.erasure_request_id = p_request_id
    and t.target_type = 'deletion_ledger'
    and t.state in ('PENDING', 'RUNNING', 'FAILED');

  -- Transition DELETION_PENDING -> DELETED through the existing lifecycle guard trigger.
  update public.subjects s
  set lifecycle_state = 'DELETED'
  where s.id = p_subject_id
    and s.workspace_id = v_req.workspace_id
    and s.lifecycle_state = 'DELETION_PENDING'
  returning s.policy_epoch into v_epoch;

  if v_epoch is null then
    raise exception 'subject must be in DELETION_PENDING to finalise erasure' using errcode = 'check_violation';
  end if;

  -- Explicit policy_epoch bump in the same transaction for the erasure completion event (Invariant 3).
  v_epoch := app.bump_policy_epoch(p_subject_id, 'erasure.completed');

  update public.erasure_requests er
  set state = 'COMPLETED',
      completed_at = now(),
      error_code = null
  where er.id = p_request_id;

  insert into public.audit_events (
    workspace_id, actor_id, action, target_type, target_id, result, policy_epoch
  ) values (
    v_req.workspace_id, v_req.requester_id, 'erasure.completed', 'subject', p_subject_id, 'OK', v_epoch
  );

  return v_epoch;
end $$;

revoke all on function app.claim_erasure_request(uuid) from public, posthumous_app;
revoke all on function app.finalise_erasure_request(uuid, uuid, int, int) from public, posthumous_app;
grant execute on function app.claim_erasure_request(uuid) to posthumous_worker;
grant execute on function app.finalise_erasure_request(uuid, uuid, int, int) to posthumous_worker;

-- ---------- Part 2: session-bound step-up (B01.4) ----------

-- Stores ONLY a lowercase 64-hex SHA-256 digest of the Neon Auth session id (never raw tokens or cookies).
alter table public.step_up_challenges
  add column if not exists session_fingerprint text
  check (session_fingerprint is null or session_fingerprint ~ '^[0-9a-f]{64}$');

alter table public.step_up_grants
  add column if not exists session_fingerprint text
  check (session_fingerprint is null or session_fingerprint ~ '^[0-9a-f]{64}$');

create index if not exists step_up_grants_account_session
  on public.step_up_grants (account_id, session_fingerprint, verified_at desc);

-- Keep session_fingerprint immutable once a challenge is issued.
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
  if (new.id, new.account_id, new.created_at, new.expires_at, new.session_fingerprint)
     is distinct from (old.id, old.account_id, old.created_at, old.expires_at, old.session_fingerprint) then
    raise exception 'step-up challenge fields are fixed once issued' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function app.step_up_rows_guard() from public;

-- Drop the 0-arg overload from 0037 before creating the default-null version so 0-arg callers resolve unambiguously.
drop function if exists app.open_step_up_challenge();

create or replace function app.open_step_up_challenge(p_session_fingerprint text default null) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); recent int; v_expires timestamptz;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_session_fingerprint is not null and p_session_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid session fingerprint' using errcode = 'invalid_parameter_value';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('step_up:' || me::text, 0));
  select count(*) into recent from step_up_challenges
    where account_id = me and created_at > now() - interval '15 minutes';
  if recent >= 3 then return null; end if;
  update step_up_challenges set consumed_at = now() where account_id = me and consumed_at is null;
  insert into step_up_challenges (account_id, expires_at, session_fingerprint)
    values (me, now() + interval '10 minutes', p_session_fingerprint)
    returning expires_at into v_expires;
  return v_expires;
end $$;
revoke all on function app.open_step_up_challenge(text) from public;
grant execute on function app.open_step_up_challenge(text) to posthumous_app;

-- Drop the 2-arg overload from 0037 before creating the default-null version so 2-arg callers resolve unambiguously.
drop function if exists app.complete_step_up(uuid, int);

create or replace function app.complete_step_up(
  p_challenge uuid,
  p_window_minutes int,
  p_session_fingerprint text default null
) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); c step_up_challenges%rowtype; v_expires timestamptz;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_window_minutes is null or p_window_minutes < 1 or p_window_minutes > 60 then
    raise exception 'step-up window out of range' using errcode = 'invalid_parameter_value';
  end if;
  if p_session_fingerprint is not null and p_session_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid session fingerprint' using errcode = 'invalid_parameter_value';
  end if;
  select * into c from step_up_challenges where id = p_challenge and account_id = me for update;
  if not found or c.consumed_at is not null or c.expires_at <= now() or c.attempts > 5 then
    raise exception 'step-up code is not valid' using errcode = 'invalid_parameter_value';
  end if;
  if c.session_fingerprint is not null and c.session_fingerprint is distinct from p_session_fingerprint then
    raise exception 'step-up session mismatch' using errcode = 'invalid_parameter_value';
  end if;
  update step_up_challenges set consumed_at = now() where id = c.id;
  insert into step_up_grants (account_id, challenge_id, verified_at, expires_at, session_fingerprint)
    values (me, c.id, now(), now() + make_interval(mins => p_window_minutes), coalesce(c.session_fingerprint, p_session_fingerprint))
    returning expires_at into v_expires;
  return v_expires;
end $$;
revoke all on function app.complete_step_up(uuid, int, text) from public;
grant execute on function app.complete_step_up(uuid, int, text) to posthumous_app;
