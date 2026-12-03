-- 0034 leave a memorial (mission X5, opt-out paths). A person invited to a memorial may leave it on their own, without
-- asking the keeper. Row-level security lets only stewards change memberships and grants, so leaving runs through this
-- narrow definer function: it acts only on the caller's own seats for one subject.
--
-- Stewards (OWNER, SUBJECT, EXECUTOR) cannot leave this way: a memorial must not lose its authority by accident. They
-- hand over or close the memorial through the governed paths instead.
--
-- The existing triggers do the rest: memberships_guard and grants_guard bump the subject's policy_epoch and suspend the
-- caller's talk sessions in the same transaction (0010_governance.sql).
--
-- Numbered 0034 to follow the export migrations 0032 and 0033, which ship in the same release.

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

  perform 1 from memberships
    where subject_id = p_subject and account_id = me and status = 'ACTIVE'
    for update;
  if not found then raise exception 'not a member of this memorial' using errcode = 'insufficient_privilege'; end if;

  if exists (
    select 1 from memberships
    where subject_id = p_subject and account_id = me and status = 'ACTIVE' and role in ('OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR')
  ) then
    raise exception 'a steward cannot leave this way' using errcode = 'invalid_parameter_value';
  end if;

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
