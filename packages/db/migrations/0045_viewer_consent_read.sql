-- 0045 allow active members (including invited VIEWER listeners) to read non-content consent states (Wave 14E).
--
-- consent_state RLS (0010_governance.sql) restricts direct table SELECT to OWNER/SUBJECT/EXECUTOR/TRUST_OPERATOR.
-- When an invited VIEWER calls buildAbacBundle (e.g. during Talk voice playback via requireAbac(..., 'memorial_voice')),
-- direct SELECT returned 0 rows, causing decide() to deny every invited listener with consent_required.
-- This SECURITY DEFINER helper returns only non-content (purpose, state) pairs for active members of the subject.

create or replace function app.subject_consent_states(p_subject_id uuid)
returns table (purpose text, state text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_ws uuid;
begin
  if app.current_account_id() is null then
    raise exception 'no verified account' using errcode = 'insufficient_privilege';
  end if;

  select s.workspace_id into v_ws
  from public.subjects s
  where s.id = p_subject_id;

  if v_ws is null then
    return;
  end if;

  if not app.has_role(
    v_ws,
    array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR', 'CONTRIBUTOR', 'REVIEWER', 'VIEWER'],
    p_subject_id
  ) then
    return;
  end if;

  return query
    select cs.purpose, cs.state
    from public.consent_state cs
    where cs.subject_id = p_subject_id;
end $$;

revoke all on function app.subject_consent_states(uuid) from public;
grant execute on function app.subject_consent_states(uuid) to posthumous_app;
