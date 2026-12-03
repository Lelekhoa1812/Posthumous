-- 0035 leave_memorial: stewards hold workspace-level seats too. An OWNER seat usually has subject_id null, so 0034's
-- steward check (subject seats only) missed it and the keeper got "not a member" instead of a clear refusal. A seat at
-- workspace level for this subject's workspace now counts for both the membership and the steward checks. Leaving still
-- revokes only the caller's seats on this subject: a workspace seat is never touched by leaving one memorial.

create or replace function app.leave_memorial(p_subject uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := app.current_account_id();
  ws uuid;
  seats integer;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  select workspace_id into ws from subjects where id = p_subject;
  if ws is null then raise exception 'not a member of this memorial' using errcode = 'insufficient_privilege'; end if;

  if exists (
    select 1 from memberships
    where workspace_id = ws and account_id = me and status = 'ACTIVE'
      and (subject_id = p_subject or subject_id is null)
      and role in ('OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR')
  ) then
    raise exception 'a steward cannot leave this way' using errcode = 'invalid_parameter_value';
  end if;

  perform 1 from memberships
    where subject_id = p_subject and account_id = me and status = 'ACTIVE'
    for update;
  if not found then raise exception 'not a member of this memorial' using errcode = 'insufficient_privilege'; end if;

  update grants set revoked_at = now()
    where subject_id = p_subject and grantee_account_id = me and revoked_at is null;

  update audience_members am set revoked_at = now()
    from audiences a
    where am.audience_id = a.id and a.subject_id = p_subject and am.account_id = me and am.revoked_at is null;

  update memberships set status = 'REVOKED'
    where subject_id = p_subject and account_id = me and status = 'ACTIVE';
  get diagnostics seats = row_count;
  return seats;
end $$;
revoke execute on function app.leave_memorial(uuid) from public;
grant execute on function app.leave_memorial(uuid) to posthumous_app;
