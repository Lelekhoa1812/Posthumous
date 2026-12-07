-- 0053 bumps policy_epoch for passkey changes across the account's workspaces (follow-up to 0050, forward-only).
--
-- create_workspace records the owner as a workspace-level membership (subject_id is null), so the subject-level loop in
-- 0050 never matched it. A credential change affects every live subject in each workspace where the account holds an
-- active membership, so bump those subjects directly. Signatures are unchanged; only the bodies are replaced.

create or replace function app.add_webauthn_credential(
  p_credential_id bytea,
  p_public_key bytea,
  p_transports text[],
  p_label text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); v_id uuid; s uuid;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  insert into webauthn_credentials (account_id, credential_id, public_key, transports, label)
    values (me, p_credential_id, p_public_key, coalesce(p_transports, '{}'), coalesce(nullif(trim(p_label), ''), 'Passkey'))
    returning id into v_id;
  for s in select id from subjects
    where lifecycle_state <> 'DELETED'
      and workspace_id in (select m.workspace_id from memberships m where m.account_id = me and m.status = 'ACTIVE')
    order by id loop
    perform app._bump_epoch(s, 'passkey_added');
  end loop;
  return v_id;
end $$;

create or replace function app.revoke_webauthn_credential(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); n int; s uuid;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  update webauthn_credentials set revoked_at = now()
    where id = p_id and account_id = me and revoked_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'passkey not found' using errcode = 'no_data_found'; end if;
  for s in select id from subjects
    where lifecycle_state <> 'DELETED'
      and workspace_id in (select m.workspace_id from memberships m where m.account_id = me and m.status = 'ACTIVE')
    order by id loop
    perform app._bump_epoch(s, 'passkey_revoked');
  end loop;
end $$;
