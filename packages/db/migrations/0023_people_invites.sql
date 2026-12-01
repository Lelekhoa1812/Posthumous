-- Keeper invite metadata, listener first-visit disclosure, and token preview (no enumeration).

alter table invitations
  add column if not exists invite_label text,
  add column if not exists grant_memorial_text boolean not null default false,
  add column if not exists grant_memorial_voice boolean not null default false;

create table listener_disclosures (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  account_id uuid not null references accounts(id),
  policy_version text not null,
  accepted_at timestamptz not null default now(),
  unique (subject_id, account_id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

create index listener_disclosures_account on listener_disclosures (account_id, subject_id);

-- Public-safe preview for signed-out accept page; invalid tokens return zero rows.
create or replace function app.peek_invitation(p_token_sha256 text)
returns table (
  subject_display_name text,
  keeper_display_name text,
  voice_active boolean,
  invite_label text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare inv invitations%rowtype;
begin
  select * into inv
  from invitations
  where token_sha256 = p_token_sha256;
  if not found
     or inv.revoked_at is not null
     or inv.accepted_at is not null
     or inv.expires_at <= now() then
    return;
  end if;
  return query
  select
    s.display_name,
    a.display_name,
  exists (
    select 1 from replicas r
    where r.subject_id = inv.subject_id
      and r.modality = 'VOICE'
      and r.state = 'ACTIVE'
  ),
  inv.invite_label,
  inv.expires_at
  from subjects s
  left join accounts a on a.id = inv.created_by
  where s.id = inv.subject_id;
end $$;

revoke execute on function app.peek_invitation(text) from public;
grant execute on function app.peek_invitation(text) to posthumous_app;

create or replace function app.accepted_invitation_subject(p_token_sha256 text) returns uuid
language sql security definer set search_path = public, pg_temp as $$
  select subject_id from invitations
  where token_sha256 = p_token_sha256 and accepted_by = app.current_account_id();
$$;
revoke execute on function app.accepted_invitation_subject(text) from public;
grant execute on function app.accepted_invitation_subject(text) to posthumous_app;

create or replace function app.record_listener_disclosure(p_subject uuid, p_version text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid;
begin
  if app.current_account_id() is null then
    raise exception 'no verified account' using errcode = 'insufficient_privilege';
  end if;
  select workspace_id into ws from subjects where id = p_subject;
  if ws is null or not app.is_member(ws) then
    raise exception 'not a member of this memorial' using errcode = 'insufficient_privilege';
  end if;
  insert into listener_disclosures (workspace_id, subject_id, account_id, policy_version)
    values (ws, p_subject, app.current_account_id(), p_version)
    on conflict (subject_id, account_id) do update
      set policy_version = excluded.policy_version, accepted_at = now();
end $$;
revoke execute on function app.record_listener_disclosure(uuid, text) from public;
grant execute on function app.record_listener_disclosure(uuid, text) to posthumous_app;

create or replace function app.accept_invitation(p_token_sha256 text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare inv invitations%rowtype; me uuid := app.current_account_id(); mid uuid;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  select * into inv from invitations where token_sha256 = p_token_sha256 for update;
  if not found or inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at <= now() then
    raise exception 'invitation not valid' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from subjects s where s.id = inv.subject_id and s.lifecycle_state in ('FROZEN', 'DELETION_PENDING', 'DELETED')) then
    raise exception 'memorial is not open to new people' using errcode = 'invalid_parameter_value';
  end if;
  update invitations set accepted_by = me, accepted_at = now() where id = inv.id;
  insert into memberships (workspace_id, account_id, subject_id, role, granted_by)
    values (inv.workspace_id, me, inv.subject_id, inv.role, inv.created_by)
    on conflict do nothing returning id into mid;
  if inv.audience_id is not null then
    insert into audience_members (audience_id, workspace_id, account_id) values (inv.audience_id, inv.workspace_id, me)
      on conflict (audience_id, account_id) do update set revoked_at = null, valid_from = now();
  end if;
  insert into grants (workspace_id, subject_id, grantee_account_id, action, audience_id, granted_by)
    select inv.workspace_id, inv.subject_id, me, a.action, inv.audience_id, inv.created_by
    from (values ('MEMORIAL_TEXT', inv.grant_memorial_text), ('MEMORIAL_VOICE', inv.grant_memorial_voice)) as a(action, wanted)
    where a.wanted
      and not exists (
        select 1 from grants g
        where g.subject_id = inv.subject_id and g.grantee_account_id = me and g.action = a.action and g.revoked_at is null
      );
  insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result)
    values (inv.workspace_id, me, 'invitation.accept', 'invitation', inv.id, 'OK');
  perform app.bump_policy_epoch(inv.subject_id, 'invitation.accept');
  return inv.workspace_id;
end $$;
revoke execute on function app.accept_invitation(text) from public;
grant execute on function app.accept_invitation(text) to posthumous_app;

alter table listener_disclosures enable row level security;
alter table listener_disclosures force row level security;

grant select, insert on listener_disclosures to posthumous_app;

create policy app_select on listener_disclosures for select to posthumous_app
  using (
    account_id = app.current_account_id()
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
  );
create policy app_insert on listener_disclosures for insert to posthumous_app
  with check (
    account_id = app.current_account_id()
    and app.is_member(workspace_id)
  );