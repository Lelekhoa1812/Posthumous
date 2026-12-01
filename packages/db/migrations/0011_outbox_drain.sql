-- 0011 cross-workspace maintenance for the schedule.
-- posthumous_worker RLS is one workspace. A drain has no workspace until it reads the outbox,
-- so these functions are the only path. They never select payload, summary, or turn text.
-- Callable only after withJob has set app.job_workspace_id. The scope value is not used.

create or replace function app.drain_outbox(p_limit int)
returns table (published int, held int)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n_pub int := 0;
  n_held int := 0;
  r record;
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'limit out of range' using errcode = 'invalid_parameter_value';
  end if;

  for r in
    select o.id
    from public.outbox o
    where o.published_at is null
      and o.attempts < 8
    order by o.created_at
    for update skip locked
    limit p_limit
  loop
    begin
      update public.outbox
        set attempts = attempts + 1,
            last_error = null,
            published_at = now()
        where id = r.id;
      n_pub := n_pub + 1;
    exception
      when others then
        update public.outbox
          set attempts = attempts + 1,
              last_error = 'publish_failed'
          where id = r.id;
        n_held := n_held + 1;
    end;
  end loop;

  update public.outbox
    set last_error = 'retry_exhausted'
    where published_at is null
      and attempts >= 8
      and last_error is distinct from 'retry_exhausted';

  return query select n_pub, n_held;
end $$;

create or replace function app.sweep_runtime_leases()
returns table (sessions_expired int, turns_flagged int)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n_sess int;
  n_turn int;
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

  return query select n_sess, n_turn;
end $$;

revoke all on function app.drain_outbox(int) from public, posthumous_app;
revoke all on function app.sweep_runtime_leases() from public, posthumous_app;
grant execute on function app.drain_outbox(int) to posthumous_worker;
grant execute on function app.sweep_runtime_leases() to posthumous_worker;
