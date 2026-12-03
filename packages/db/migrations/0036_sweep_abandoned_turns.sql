-- 0036 close abandoned turns (mission X4, docs/ops/slo.md finding 1). sweep_runtime_leases (0011) only sets
-- cancel_requested on a turn still PROCESSING after 10 minutes; the worker that holds the turn closes it at its next
-- check. When that worker is gone (a function killed mid-turn), nobody does, and the turn stays PROCESSING for good: it
-- is never reported and the operator report cannot see it.
--
-- The sweep now also closes turns that were flagged and are still PROCESSING 20 minutes after they started. The turn
-- route's budget is 60 seconds, so no live worker can still hold one. The turn becomes FAILED with error_code
-- 'abandoned' (counted in the failure rate), its fence moves so a late writer cannot commit, and any step left
-- STARTED becomes OUTCOME_UNKNOWN, because it may have run.
--
-- The return type gains a column, so the function is dropped and recreated with the same grants.

drop function if exists app.sweep_runtime_leases();

create function app.sweep_runtime_leases()
returns table (sessions_expired int, turns_flagged int, turns_closed int)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n_sess int;
  n_turn int;
  n_closed int;
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;

  update public.sessions
    set state = 'EXPIRED',
        closed_at = coalesce(closed_at, now()),
        close_reason = 'expired'
    where state = 'ACTIVE'
      and expires_at <= now();
  get diagnostics n_sess = row_count;

  update public.turns
    set cancel_requested = true
    where state = 'PROCESSING'
      and cancel_requested = false
      and created_at <= now() - interval '10 minutes';
  get diagnostics n_turn = row_count;

  with closed as (
    update public.turns
      set state = 'FAILED', error_code = 'abandoned', fence = fence + 1
      where state = 'PROCESSING'
        and cancel_requested = true
        and created_at <= now() - interval '20 minutes'
      returning id
  ), steps as (
    update public.turn_steps s
      set status = 'OUTCOME_UNKNOWN', finished_at = now()
      from closed
      where s.turn_id = closed.id and s.status = 'STARTED'
      returning s.turn_id
  )
  select count(*) into n_closed from closed;
  return query select n_sess, n_turn, n_closed;
end $$;

revoke all on function app.sweep_runtime_leases() from public, posthumous_app;
grant execute on function app.sweep_runtime_leases() to posthumous_worker;
