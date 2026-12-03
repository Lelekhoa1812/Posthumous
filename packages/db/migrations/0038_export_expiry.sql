-- 0038 export expiry (mission X3). A READY archive has a 7-day lifetime (exports.expires_at). After it, the view already
-- reads EXPIRED and downloads are refused, but the object stayed in storage. The maintenance sweep now lists due
-- archives, deletes each object, and only then marks the row EXPIRED, so a failed delete is retried on the next run
-- instead of leaving an orphan. Both functions run only under the worker role with a job scope, like
-- sweep_runtime_leases (0011, 0036), because one run spans every workspace.
--
-- Numbered 0038: 0037 is reserved for the step-up work (X7).

create or replace function app.due_export_objects(p_limit int)
returns table (export_id uuid, bucket text, object_key text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  return query
    select e.id, e.bucket, e.object_key from exports e
    where e.state = 'READY' and e.expires_at <= now() and e.object_key is not null
    order by e.expires_at
    limit greatest(1, least(p_limit, 100));
end $$;

create or replace function app.mark_export_expired(p_export uuid)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  update exports set state = 'EXPIRED', finished_at = coalesce(finished_at, now())
    where id = p_export and state = 'READY' and expires_at <= now();
  get diagnostics n = row_count;
  return n = 1;
end $$;

revoke all on function app.due_export_objects(int) from public, posthumous_app;
revoke all on function app.mark_export_expired(uuid) from public, posthumous_app;
grant execute on function app.due_export_objects(int) to posthumous_worker;
grant execute on function app.mark_export_expired(uuid) to posthumous_worker;
