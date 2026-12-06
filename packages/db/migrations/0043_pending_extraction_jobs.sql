-- 0043 cross-workspace pending extraction job listing for background drain (Wave 13B / B02).
-- posthumous_worker RLS is scoped to one workspace. The background drain has no workspace until it
-- lists due extract_claims jobs, so this SECURITY DEFINER function returns non-content IDs only
-- (job_id, workspace_id, subject_id, asset_id) and runs only after withJob sets app.job_workspace_id.
-- Each listed job is then executed inside its own workspace/subject withJob scope by runClaimExtraction.

create or replace function app.pending_extraction_jobs(p_grace_s int default 60, p_limit int default 3)
returns table (job_id uuid, workspace_id uuid, subject_id uuid, asset_id uuid)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_grace int := greatest(0, least(coalesce(p_grace_s, 60), 3600));
  v_limit int := greatest(1, least(coalesce(p_limit, 3), 10));
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;

  return query
    select wj.id as job_id, wj.workspace_id, wj.subject_id, av.asset_id
    from public.workflow_jobs wj
    join public.asset_versions av
      on av.id = (
        case
          when wj.idempotency_key ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:'
          then split_part(wj.idempotency_key, ':', 1)::uuid
          else null
        end
      )
     and av.workspace_id = wj.workspace_id
    join public.assets a
      on a.id = av.asset_id
     and a.workspace_id = wj.workspace_id
     and a.subject_id = wj.subject_id
     and a.state = 'PROCESSING'
    where wj.type = 'extract_claims'
      and wj.subject_id is not null
      and (
        (wj.state = 'PENDING' and wj.updated_at <= now() - make_interval(secs => v_grace))
        or (wj.state = 'FAILED_RETRYABLE' and wj.attempts < 5 and wj.updated_at <= now() - make_interval(secs => v_grace))
        or (wj.state = 'RUNNING' and wj.updated_at <= now() - interval '15 minutes')
      )
    order by wj.updated_at asc
    limit v_limit;
end $$;

revoke all on function app.pending_extraction_jobs(int, int) from public, posthumous_app;
grant execute on function app.pending_extraction_jobs(int, int) to posthumous_worker;
