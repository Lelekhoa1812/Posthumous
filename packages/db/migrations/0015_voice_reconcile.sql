-- 0015 voice reconciler. A request that stops mid-build leaves a voice replica in PROVISIONING or VALIDATING,
-- which blocks the next build. Consent revocation and failed provider deletes leave DELETING rows that still hold
-- a voice at the provider. The schedule lists those rows here (ids and states only, across workspaces) and then
-- repairs each one inside its own job scope.

create or replace function app.stale_voice_replicas(p_build_stale_s int, p_delete_stale_s int, p_limit int)
returns table (id uuid, workspace_id uuid, subject_id uuid, state text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50
     or p_build_stale_s is null or p_build_stale_s < 0
     or p_delete_stale_s is null or p_delete_stale_s < 0 then
    raise exception 'argument out of range' using errcode = 'invalid_parameter_value';
  end if;
  return query
    select r.id, r.workspace_id, r.subject_id, r.state
    from public.replicas r
    where r.modality = 'VOICE'
      and ((r.state in ('PROVISIONING', 'VALIDATING') and r.updated_at < now() - make_interval(secs => p_build_stale_s))
        or (r.state = 'DELETING' and r.updated_at < now() - make_interval(secs => p_delete_stale_s)))
    order by r.updated_at
    limit p_limit;
end $$;

revoke execute on function app.stale_voice_replicas(int, int, int) from public, posthumous_app;
grant execute on function app.stale_voice_replicas(int, int, int) to posthumous_worker;
