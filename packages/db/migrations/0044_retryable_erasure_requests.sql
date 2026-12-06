-- 0044 worker-only helper to list retryable FAILED erasure requests (Wave 13C / B08).
--
-- erasure_requests and erasure_tasks enforce workspace-scoped RLS for posthumous_worker; cross-workspace
-- maintenance jobs (lease-sweep) call this SECURITY DEFINER function under withJob(MAINTENANCE_WORKSPACE_ID),
-- matching app.due_export_objects (0038) and app.due_orphaned_export_objects (0040).

create or replace function app.due_retryable_erasure_requests(
  p_limit int default 10,
  p_max_attempts int default 5,
  p_cooldown_minutes int default 5
)
returns table (
  request_id uuid,
  workspace_id uuid,
  subject_id uuid,
  state text,
  failed_attempts int,
  last_updated_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 10), 100));
  v_max_attempts int := greatest(1, least(coalesce(p_max_attempts, 5), 100));
  v_cooldown_mins int := greatest(0, least(coalesce(p_cooldown_minutes, 5), 10080));
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  return query
    select
      er.id as request_id,
      er.workspace_id,
      er.subject_id,
      er.state,
      max(t.attempts)::int as failed_attempts,
      max(t.updated_at) as last_updated_at
    from public.erasure_requests er
    join public.erasure_tasks t
      on t.erasure_request_id = er.id
     and t.workspace_id = er.workspace_id
     and t.state = 'FAILED'
    where er.state = 'FAILED'
    group by er.id, er.workspace_id, er.subject_id, er.state
    having max(t.attempts) < v_max_attempts
       and max(t.updated_at) < now() - make_interval(mins => v_cooldown_mins)
    order by max(t.updated_at) asc
    limit v_limit;
end $$;

revoke all on function app.due_retryable_erasure_requests(int, int, int) from public, posthumous_app;
grant execute on function app.due_retryable_erasure_requests(int, int, int) to posthumous_worker;
