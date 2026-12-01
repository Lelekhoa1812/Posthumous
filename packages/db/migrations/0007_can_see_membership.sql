-- Audience visibility also requires a live workspace membership, so revoking a membership revokes every audience
-- path at once even if audience_members rows linger.
create or replace function app.can_see(ws uuid, subj uuid, aud uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select app.has_role(ws, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subj)
    or (aud is not null and app.is_member(ws) and exists (
      select 1 from audience_members am
      where am.audience_id = aud and am.workspace_id = ws and am.account_id = app.current_account_id()
        and am.revoked_at is null and am.valid_from <= now() and (am.expires_at is null or am.expires_at > now())))
$$;
