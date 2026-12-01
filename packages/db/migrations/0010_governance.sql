-- 0010 governance: authority tables writable only by governing roles, consent folded from immutable events,
-- subject lifecycle guarded in the database, and every authority change bumping policy_epoch in the same transaction.

-- ---------- epoch and session primitives (internal; not executable by application roles) ----------

create or replace function app._bump_epoch(subj uuid, reason text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid; e bigint;
begin
  update subjects set policy_epoch = policy_epoch + 1 where id = subj returning workspace_id, policy_epoch into ws, e;
  if ws is null then raise exception 'unknown subject'; end if;
  update workspaces set policy_epoch = policy_epoch + 1 where id = ws;
  insert into outbox (workspace_id, aggregate_type, aggregate_id, event_type, payload)
    values (ws, 'subject', subj, 'policy_epoch.bumped', jsonb_build_object('epoch', e, 'reason', reason));
  return e;
end $$;

create or replace function app._bump_workspace_epoch(ws uuid, reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s uuid;
begin
  for s in select id from subjects where workspace_id = ws and lifecycle_state <> 'DELETED' order by id loop
    perform app._bump_epoch(s, reason);
  end loop;
end $$;

-- Suspends live sessions and flags in-flight turns; the turn ledger refuses to commit a cancelled turn.
create or replace function app._suspend_sessions(p_ws uuid, p_subject uuid, p_viewer uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  with s as (
    update sessions set state = 'SUSPENDED', close_reason = p_reason
    where workspace_id = p_ws and state = 'ACTIVE'
      and (p_subject is null or subject_id = p_subject) and (p_viewer is null or viewer_id = p_viewer)
    returning id)
  update turns set cancel_requested = true where state = 'PROCESSING' and session_id in (select id from s);
end $$;

create or replace function app.bump_policy_epoch(subj uuid, reason text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid;
begin
  select workspace_id into ws from subjects where id = subj;
  if ws is null then raise exception 'unknown subject'; end if;
  if (app.current_account_id() is not null and not app.is_member(ws))
     or (app.job_workspace_id() is not null and ws <> app.job_workspace_id()) then
    raise exception 'not permitted' using errcode = 'insufficient_privilege';
  end if;
  return app._bump_epoch(subj, reason);
end $$;

revoke execute on function app._bump_epoch(uuid, text) from public, posthumous_app, posthumous_worker;
revoke execute on function app._bump_workspace_epoch(uuid, text) from public, posthumous_app, posthumous_worker;
revoke execute on function app._suspend_sessions(uuid, uuid, uuid, text) from public, posthumous_app, posthumous_worker;

-- ---------- consent: immutable events fold into consent_state ----------

create or replace function app.consent_fold() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare cur consent_state%rowtype; ok boolean;
begin
  select * into cur from consent_state where subject_id = new.subject_id and purpose = new.purpose for update;
  if not found or new.version > cur.version then
    ok := new.decision = 'PENDING';
  elsif new.version = cur.version then
    ok := (cur.state, new.decision) in (('PENDING', 'VERIFIED'), ('PENDING', 'REJECTED'), ('PENDING', 'REVOKED'),
      ('VERIFIED', 'ACTIVE'), ('VERIFIED', 'REJECTED'), ('VERIFIED', 'REVOKED'), ('ACTIVE', 'REVOKED'), ('ACTIVE', 'EXPIRED'));
  else
    ok := false;
  end if;
  if not ok then
    raise exception 'consent transition % v% -> % v% not allowed', coalesce(cur.state, 'NONE'), coalesce(cur.version, 0),
      new.decision, new.version using errcode = 'check_violation';
  end if;
  insert into consent_state (workspace_id, subject_id, purpose, version, state, event_id, scope_json, expires_at, updated_at)
    values (new.workspace_id, new.subject_id, new.purpose, new.version, new.decision, new.id, new.scope_json,
      (new.scope_json ->> 'expires_at')::timestamptz, now())
    on conflict (subject_id, purpose) do update set version = excluded.version, state = excluded.state,
      event_id = excluded.event_id, scope_json = excluded.scope_json, expires_at = excluded.expires_at, updated_at = now();
  perform app._bump_epoch(new.subject_id, 'consent.' || new.purpose || '.' || lower(new.decision));
  if new.decision in ('REVOKED', 'EXPIRED') and new.purpose like 'posthumous_%' then
    perform app._suspend_sessions(new.workspace_id, new.subject_id, null, 'consent.revoked');
  end if;
  return null;
end $$;
create trigger consent_events_fold after insert on consent_events for each row execute function app.consent_fold();

-- An executor may withdraw consent but never grant or widen it.
drop policy app_insert on consent_events;
create policy app_insert on consent_events for insert to posthumous_app with check (
  actor_account_id = app.current_account_id() and (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id)
    or (decision = 'REVOKED' and app.has_role(workspace_id, array['EXECUTOR'], subject_id))));

-- ---------- governance table policies (replace the member-wide policy from 0006) ----------

drop policy app_member on grants;
drop policy app_member on audiences;
drop policy app_member on audience_members;
drop policy app_member on invitations;
drop policy app_member on consent_state;
drop policy app_member on authority_cases;

create policy app_select on grants for select to posthumous_app using (
  grantee_account_id = app.current_account_id() or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));
create policy app_insert on grants for insert to posthumous_app with check (
  granted_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));
create policy app_update on grants for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));

create policy app_select on audiences for select to posthumous_app using (app.is_member(workspace_id));
create policy app_insert on audiences for insert to posthumous_app with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id));
create policy app_update on audiences for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id));

create policy app_select on audience_members for select to posthumous_app using (
  account_id = app.current_account_id() or exists (select 1 from audiences a where a.id = audience_id
    and app.has_role(a.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], a.subject_id)));
create policy app_insert on audience_members for insert to posthumous_app with check (
  exists (select 1 from audiences a where a.id = audience_id and a.workspace_id = audience_members.workspace_id
    and app.has_role(a.workspace_id, array['OWNER', 'SUBJECT'], a.subject_id)));
create policy app_update on audience_members for update to posthumous_app
  using (exists (select 1 from audiences a where a.id = audience_id and app.has_role(a.workspace_id, array['OWNER', 'SUBJECT'], a.subject_id)))
  with check (exists (select 1 from audiences a where a.id = audience_id and app.has_role(a.workspace_id, array['OWNER', 'SUBJECT'], a.subject_id)));

create policy app_select on invitations for select to posthumous_app using (
  app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));
create policy app_insert on invitations for insert to posthumous_app with check (
  created_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
  and (role <> 'EXECUTOR' or app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id)));
create policy app_update on invitations for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));

create policy app_select on consent_state for select to posthumous_app using (
  app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

create policy app_select on authority_cases for select to posthumous_app using (
  requester_id = app.current_account_id() or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));
create policy app_insert on authority_cases for insert to posthumous_app with check (
  requester_id = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));
create policy app_update on authority_cases for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

-- ---------- row guards ----------

-- Grants are versioned rows: only revocation (one-way) and expiry may change after insert.
create or replace function app.grants_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (new.workspace_id, new.subject_id, new.grantee_account_id, new.action, new.resource_scope, new.audience_id, new.version,
        new.valid_from, new.granted_by, new.created_at)
       is distinct from (old.workspace_id, old.subject_id, old.grantee_account_id, old.action, old.resource_scope, old.audience_id,
        old.version, old.valid_from, old.granted_by, old.created_at)
       or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
       or (old.expires_at is not null and (new.expires_at is null or new.expires_at > old.expires_at)) then
      raise exception 'grants are immutable except one-way revocation or shortened expiry' using errcode = 'check_violation';
    end if;
    perform app._bump_epoch(new.subject_id, 'grant.update');
    if new.revoked_at is not null and old.revoked_at is null then
      perform app._suspend_sessions(new.workspace_id, new.subject_id, new.grantee_account_id, 'grant.revoked');
    end if;
  else
    perform app._bump_epoch(new.subject_id, 'grant.create');
  end if;
  return null;
end $$;
create trigger grants_guard after insert or update on grants for each row execute function app.grants_guard();

-- Membership rows: only status/revoked_at change; REVOKED is terminal (re-admission is a new row).
create or replace function app.memberships_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (new.workspace_id, new.account_id, new.subject_id, new.role, new.granted_by, new.created_at)
       is distinct from (old.workspace_id, old.account_id, old.subject_id, old.role, old.granted_by, old.created_at)
       or old.status = 'REVOKED' and new.status <> 'REVOKED' then
      raise exception 'membership identity is immutable and REVOKED is terminal' using errcode = 'check_violation';
    end if;
    if new.status = old.status then return null; end if;
    if new.status <> 'ACTIVE' then
      perform app._suspend_sessions(new.workspace_id, new.subject_id, new.account_id, 'membership.' || lower(new.status));
    end if;
  end if;
  if new.subject_id is not null then
    perform app._bump_epoch(new.subject_id, 'membership.' || lower(tg_op));
  else
    perform app._bump_workspace_epoch(new.workspace_id, 'membership.' || lower(tg_op));
  end if;
  return null;
end $$;
create trigger memberships_guard after insert or update on memberships for each row execute function app.memberships_guard();

create or replace function app.memberships_stamp() returns trigger
language plpgsql as $$
begin
  if new.status = 'REVOKED' and old.status <> 'REVOKED' then new.revoked_at := coalesce(new.revoked_at, now()); end if;
  return new;
end $$;
create trigger memberships_stamp before update on memberships for each row execute function app.memberships_stamp();

create or replace function app.audience_members_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare subj uuid;
begin
  select subject_id into subj from audiences where id = new.audience_id;
  perform app._bump_epoch(subj, 'audience_member.' || lower(tg_op));
  if tg_op = 'UPDATE' and new.revoked_at is not null and old.revoked_at is null then
    perform app._suspend_sessions(new.workspace_id, subj, new.account_id, 'audience.revoked');
  end if;
  return null;
end $$;
create trigger audience_members_guard after insert or update on audience_members for each row execute function app.audience_members_guard();

-- Authority cases: decisions append-only, one per reviewer, never the requester; APPROVED needs the approval quorum.
create or replace function app.authority_cases_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare n_total int; n_distinct int; n_approve int; n_reject int; me uuid := app.current_account_id();
begin
  if (new.workspace_id, new.subject_id, new.type, new.requester_id, new.created_at)
     is distinct from (old.workspace_id, old.subject_id, old.type, old.requester_id, old.created_at)
     or new.required_approvals < old.required_approvals
     or jsonb_typeof(new.reviewer_decisions) <> 'array'
     or not (old.reviewer_decisions <@ new.reviewer_decisions) then
    raise exception 'authority case identity is immutable and decisions are append-only' using errcode = 'check_violation';
  end if;
  if old.status in ('APPROVED', 'REJECTED', 'WITHDRAWN', 'RESOLVED') and new.status <> old.status then
    raise exception 'authority case is closed' using errcode = 'check_violation';
  end if;
  if me is not null and exists (select 1 from jsonb_array_elements(new.reviewer_decisions) d
      where not (d in (select jsonb_array_elements(old.reviewer_decisions))) and d ->> 'reviewer_id' <> me::text) then
    raise exception 'a reviewer may only record their own decision' using errcode = 'insufficient_privilege';
  end if;
  select count(*), count(distinct d ->> 'reviewer_id'), count(*) filter (where d ->> 'decision' = 'APPROVE'),
         count(*) filter (where d ->> 'decision' = 'REJECT')
    into n_total, n_distinct, n_approve, n_reject from jsonb_array_elements(new.reviewer_decisions) d;
  if n_total <> n_distinct or exists (select 1 from jsonb_array_elements(new.reviewer_decisions) d
      where d ->> 'reviewer_id' = new.requester_id::text) then
    raise exception 'each reviewer decides once and the requester cannot review' using errcode = 'check_violation';
  end if;
  if new.status = 'APPROVED' and old.status <> 'APPROVED' and (n_approve < new.required_approvals or n_reject > 0) then
    raise exception 'approval quorum not met' using errcode = 'check_violation';
  end if;
  if new.status = 'APPROVED' and old.status <> 'APPROVED' then new.resolved_at := coalesce(new.resolved_at, now()); end if;
  return new;
end $$;
create trigger authority_cases_guard before update on authority_cases for each row execute function app.authority_cases_guard();

-- Subject lifecycle (BUILD.md §3). FROZEN remembers and restores the prior state; activation needs an approved case and,
-- for non-fixture subjects, the global `activation.real_subjects` flag (off: no identity/death verification service).
create or replace function app.subjects_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare ok boolean; f text := old.lifecycle_state; t text := new.lifecycle_state;
begin
  if tg_op = 'INSERT' then
    if new.lifecycle_state <> 'DRAFT' or new.frozen_from_state is not null then
      raise exception 'subjects start in DRAFT' using errcode = 'check_violation';
    end if;
    if new.is_fixture and app.current_account_id() is not null
       and not exists (select 1 from accounts where id = app.current_account_id() and oidc_issuer = 'fixture') then
      raise exception 'only fixture accounts create fixture subjects' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if new.is_fixture is distinct from old.is_fixture or new.workspace_id is distinct from old.workspace_id then
    raise exception 'subject fixture flag and workspace are immutable' using errcode = 'check_violation';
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
      ('ACTIVATION_PENDING', 'SEALED_LIVING'), ('ACTIVATION_PENDING', 'ACTIVE_MEMORIAL'));
  end if;
  if not ok then
    raise exception 'subject transition % -> % not allowed', f, t using errcode = 'check_violation';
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
create trigger subjects_guard before insert or update on subjects for each row execute function app.subjects_guard();

revoke execute on function app.consent_fold() from public;
revoke execute on function app.grants_guard() from public;
revoke execute on function app.memberships_guard() from public;
revoke execute on function app.audience_members_guard() from public;
revoke execute on function app.authority_cases_guard() from public;
revoke execute on function app.subjects_guard() from public;
