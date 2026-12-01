-- Read a subject's policy epoch under a share lock so a concurrent app.bump_policy_epoch waits until the reader's
-- transaction ends. Viewers have no UPDATE policy on subjects, so they cannot take the lock directly.
create or replace function app.lock_subject_epoch(p_subject uuid) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid; e bigint;
begin
  select workspace_id, policy_epoch into ws, e from subjects where id = p_subject for share;
  if ws is null then raise exception 'unknown subject'; end if;
  if (app.current_account_id() is not null and not app.is_member(ws))
     or (app.job_workspace_id() is not null and ws <> app.job_workspace_id()) then
    raise exception 'not permitted' using errcode = 'insufficient_privilege';
  end if;
  return e;
end $$;

revoke execute on function app.lock_subject_epoch(uuid) from public;
grant execute on function app.lock_subject_epoch(uuid) to posthumous_app, posthumous_worker;
