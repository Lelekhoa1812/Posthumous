-- Posthumous memorials (ADR 0008). An owner may open a memorial for someone who died without enrolling:
-- the owner attests the death, records posthumous consent through the terms confirmation, and the subject
-- moves DRAFT -> ACTIVE_MEMORIAL with no review. The global flag below is the server-side kill switch.

alter table subjects
  add column deceased_attested_at timestamptz,
  add column deceased_attested_by uuid references accounts(id),
  add constraint subjects_deceased_attestation_pair check ((deceased_attested_at is null) = (deceased_attested_by is null));

insert into feature_flags (scope_type, scope_id, flag, enabled, reason)
values ('GLOBAL', '*', 'posthumous.owner_activation', true, 'ADR 0008: owner opens memorials for people who died without enrolling')
on conflict (scope_type, scope_id, flag) do nothing;

create or replace function app.subjects_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare ok boolean; f text := old.lifecycle_state; t text := new.lifecycle_state; actor uuid := app.current_account_id();
begin
  if tg_op = 'INSERT' then
    if new.lifecycle_state <> 'DRAFT' or new.frozen_from_state is not null then
      raise exception 'subjects start in DRAFT' using errcode = 'check_violation';
    end if;
    if new.deceased_attested_at is not null then
      raise exception 'death is attested after creation' using errcode = 'check_violation';
    end if;
    if new.is_fixture and actor is not null
       and not exists (select 1 from accounts where id = actor and oidc_issuer = 'fixture') then
      raise exception 'only fixture accounts create fixture subjects' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if new.is_fixture is distinct from old.is_fixture or new.workspace_id is distinct from old.workspace_id then
    raise exception 'subject fixture flag and workspace are immutable' using errcode = 'check_violation';
  end if;
  if new.deceased_attested_at is distinct from old.deceased_attested_at
     or new.deceased_attested_by is distinct from old.deceased_attested_by then
    if old.deceased_attested_at is not null or old.lifecycle_state <> 'DRAFT' then
      raise exception 'death attestation is set once, while the subject is a draft' using errcode = 'check_violation';
    end if;
    if actor is not null and (new.deceased_attested_by is distinct from actor
       or not app.has_role(new.workspace_id, array['OWNER'])) then
      raise exception 'only the attesting owner records a death' using errcode = 'insufficient_privilege';
    end if;
    if exists (select 1 from memberships m where m.subject_id = new.id and m.role = 'SUBJECT' and m.status = 'ACTIVE') then
      raise exception 'an enrolled subject speaks for themselves' using errcode = 'check_violation';
    end if;
  end if;
  if t is not distinct from f then
    if new.frozen_from_state is distinct from old.frozen_from_state then
      raise exception 'frozen_from_state is managed by lifecycle transitions' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if t = 'FROZEN' then
    ok := f not in ('DELETION_PENDING', 'DELETED');
    new.frozen_from_state := f;
  elsif f = 'FROZEN' then
    ok := t = old.frozen_from_state or t = 'DELETION_PENDING';
    new.frozen_from_state := null;
  elsif t = 'DELETION_PENDING' then
    ok := f <> 'DELETED';
  elsif t = 'DELETED' then
    ok := f = 'DELETION_PENDING';
  else
    ok := (f, t) in (('DRAFT', 'ENROLLED'), ('ENROLLED', 'CAPTURING'), ('CAPTURING', 'REVIEW_READY'), ('REVIEW_READY', 'CAPTURING'),
      ('REVIEW_READY', 'SEALED_LIVING'), ('SEALED_LIVING', 'CAPTURING'), ('SEALED_LIVING', 'ACTIVATION_PENDING'),
      ('ACTIVATION_PENDING', 'SEALED_LIVING'), ('ACTIVATION_PENDING', 'ACTIVE_MEMORIAL'), ('DRAFT', 'ACTIVE_MEMORIAL'));
  end if;
  if not ok then
    raise exception 'subject transition % -> % not allowed', f, t using errcode = 'check_violation';
  end if;
  if t = 'ENROLLED' and new.deceased_attested_at is not null then
    raise exception 'a subject attested as deceased cannot enrol' using errcode = 'check_violation';
  end if;
  if t = 'ACTIVE_MEMORIAL' and f = 'ACTIVATION_PENDING' then
    if not exists (select 1 from authority_cases c where c.subject_id = new.id and c.type = 'ACTIVATION' and c.status = 'APPROVED') then
      raise exception 'activation requires an approved authority case' using errcode = 'check_violation';
    end if;
    if not new.is_fixture and not coalesce((select enabled from feature_flags
        where scope_type = 'GLOBAL' and scope_id = '*' and flag = 'activation.real_subjects'), false) then
      raise exception 'activation of real subjects is blocked' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if t = 'ACTIVE_MEMORIAL' and f = 'DRAFT' then
    if new.deceased_attested_at is null then
      raise exception 'opening a posthumous memorial needs a death attestation' using errcode = 'check_violation';
    end if;
    if not coalesce((select enabled from feature_flags
        where scope_type = 'GLOBAL' and scope_id = '*' and flag = 'posthumous.owner_activation'), false) then
      raise exception 'posthumous memorials are switched off' using errcode = 'insufficient_privilege';
    end if;
    if not exists (select 1 from consent_state cs where cs.subject_id = new.id and cs.purpose = 'posthumous_text' and cs.state = 'ACTIVE') then
      raise exception 'opening a posthumous memorial needs active posthumous_text consent' using errcode = 'check_violation';
    end if;
  end if;
  new.policy_epoch := old.policy_epoch + 1;
  update workspaces set policy_epoch = policy_epoch + 1 where id = new.workspace_id;
  insert into outbox (workspace_id, aggregate_type, aggregate_id, event_type, payload)
    values (new.workspace_id, 'subject', new.id, 'subject.lifecycle_changed',
      jsonb_build_object('from', f, 'to', t, 'epoch', new.policy_epoch));
  if t in ('FROZEN', 'DELETION_PENDING', 'DELETED') then
    perform app._suspend_sessions(new.workspace_id, new.id, null, 'subject.' || lower(t));
  end if;
  return new;
end $$;
revoke execute on function app.subjects_guard() from public;

-- A person attested as deceased never gains a SUBJECT seat; the owner stewards the memorial.
create or replace function app.memberships_posthumous_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.role = 'SUBJECT' and new.status = 'ACTIVE' and new.subject_id is not null
     and exists (select 1 from subjects s where s.id = new.subject_id and s.deceased_attested_at is not null) then
    raise exception 'a subject attested as deceased has no subject seat' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger memberships_posthumous_guard before insert or update on memberships
  for each row execute function app.memberships_posthumous_guard();
revoke execute on function app.memberships_posthumous_guard() from public;
