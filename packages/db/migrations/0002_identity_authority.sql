-- 0002 identity, membership, consent, grants, audit, outbox.
-- Enumerations are text + CHECK so new states are an additive migration, not a type rewrite.

create table workspaces (
  id uuid primary key default uuidv7(),
  name text not null check (length(name) between 1 and 200),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'FROZEN', 'DELETION_PENDING', 'DELETED')),
  region text not null default 'aws-us-east-2',
  policy_version text not null default 'pilot-2026-12',
  policy_epoch bigint not null default 1,
  created_at timestamptz not null default now()
);

create table accounts (
  id uuid primary key default uuidv7(),
  oidc_issuer text not null,
  oidc_sub text not null,
  email citext,
  display_name text,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'SUSPENDED', 'DELETED')),
  locale text not null default 'en' check (locale in ('en', 'vi')),
  adult_attested_at timestamptz,
  created_at timestamptz not null default now(),
  unique (oidc_issuer, oidc_sub)
);

create table subjects (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  owner_account_id uuid references accounts(id),
  lifecycle_state text not null default 'DRAFT' check (lifecycle_state in (
    'DRAFT', 'ENROLLED', 'CAPTURING', 'REVIEW_READY', 'SEALED_LIVING', 'ACTIVATION_PENDING', 'ACTIVE_MEMORIAL',
    'FROZEN', 'DELETION_PENDING', 'DELETED')),
  frozen_from_state text,
  display_name text not null check (length(display_name) between 1 and 200),
  birth_year int,
  birth_precision text not null default 'UNKNOWN' check (birth_precision in ('UNKNOWN', 'YEAR', 'MONTH', 'DAY')),
  locale text not null default 'en' check (locale in ('en', 'vi')),
  is_fixture boolean not null default false,
  active_snapshot_id uuid,
  policy_epoch bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create trigger subjects_touch before update on subjects for each row execute function app.touch_updated_at();

-- Roles are per workspace; subject_id narrows a role to one subject (executor, reviewer, viewer of X).
create table memberships (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  account_id uuid not null references accounts(id),
  subject_id uuid,
  role text not null check (role in ('OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR', 'REVIEWER', 'VIEWER', 'TRUST_OPERATOR')),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  granted_by uuid references accounts(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);
create unique index memberships_unique_active on memberships (workspace_id, account_id, coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid), role)
  where status = 'ACTIVE';
create index memberships_account on memberships (account_id) where status = 'ACTIVE';

create table audiences (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  name text not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'RETIRED')),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

create table audience_members (
  audience_id uuid not null,
  workspace_id uuid not null,
  account_id uuid not null references accounts(id),
  valid_from timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  primary key (audience_id, account_id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);

create table person_entities (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  label text not null,
  aliases text[] not null default '{}',
  verified_account_id uuid references accounts(id),
  is_subject_self boolean not null default false,
  audience_id uuid,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);

create table relationships (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  from_person_id uuid not null,
  to_person_id uuid not null,
  relationship_type text not null,
  valid_from date,
  valid_to date,
  evidence_status text not null default 'PENDING' check (evidence_status in ('PENDING', 'APPROVED', 'REJECTED', 'RESTRICTED')),
  audience_id uuid,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, from_person_id) references person_entities(workspace_id, id),
  foreign key (workspace_id, to_person_id) references person_entities(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);

create table grants (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  grantee_account_id uuid not null references accounts(id),
  action text not null check (action in ('ARCHIVE_VIEW', 'MEMORIAL_TEXT', 'MEMORIAL_VOICE', 'MEMORIAL_VIDEO', 'ORIGINAL_MEDIA',
    'CONTRIBUTE', 'REVIEW', 'EXPORT', 'PREVIEW')),
  resource_scope jsonb not null default '{}'::jsonb,
  audience_id uuid,
  version int not null default 1,
  valid_from timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  granted_by uuid not null references accounts(id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);
create index grants_lookup on grants (subject_id, grantee_account_id, action) where revoked_at is null;

-- Consent is immutable evidence; consent_state is the transactional current view.
create table consent_events (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  version int not null,
  purpose text not null check (purpose in ('archive', 'transcription', 'biometric_match', 'style_model', 'voice_replica',
    'face_replica', 'posthumous_text', 'posthumous_voice', 'posthumous_video', 'provider_transfer', 'export', 'retention')),
  decision text not null check (decision in ('PENDING', 'VERIFIED', 'ACTIVE', 'REVOKED', 'EXPIRED', 'REJECTED')),
  scope_json jsonb not null default '{}'::jsonb,
  signed_at timestamptz,
  verification_ref text,
  artifact_id uuid,
  policy_version text not null,
  supersedes_id uuid references consent_events(id),
  actor_account_id uuid not null references accounts(id),
  created_at timestamptz not null default now(),
  unique (subject_id, purpose, version, decision),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

create table consent_state (
  workspace_id uuid not null,
  subject_id uuid not null,
  purpose text not null,
  version int not null,
  state text not null check (state in ('PENDING', 'VERIFIED', 'ACTIVE', 'REVOKED', 'EXPIRED', 'REJECTED')),
  event_id uuid not null references consent_events(id),
  scope_json jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (subject_id, purpose),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

create table authority_cases (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  type text not null check (type in ('ACTIVATION', 'DISPUTE', 'FREEZE', 'IDENTITY', 'ERASURE_HOLD')),
  status text not null default 'OPEN' check (status in ('OPEN', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'RESOLVED')),
  requester_id uuid not null references accounts(id),
  restricted_evidence_ref text,
  reason text,
  reviewer_decisions jsonb not null default '[]'::jsonb,
  required_approvals int not null default 2,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

create table invitations (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  token_sha256 text not null unique,
  role text not null check (role in ('EXECUTOR', 'CONTRIBUTOR', 'REVIEWER', 'VIEWER')),
  audience_id uuid,
  invited_email citext,
  expires_at timestamptz not null,
  accepted_by uuid references accounts(id),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references accounts(id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);

-- Audit: append-only, per-workspace hash chain. No content, only identifiers and results.
create table audit_events (
  id uuid primary key default uuidv7(),
  workspace_id uuid,
  actor_id uuid,
  action text not null,
  target_type text not null,
  target_id uuid,
  result text not null check (result in ('ALLOW', 'DENY', 'ERROR', 'OK')),
  reason_code text,
  policy_epoch bigint,
  trace_id text,
  occurred_at timestamptz not null default clock_timestamp(),
  prev_hash text,
  integrity_hash text not null
);
create index audit_events_ws_time on audit_events (workspace_id, occurred_at);

create or replace function app.audit_chain() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text;
begin
  perform pg_advisory_xact_lock(hashtextextended(coalesce(new.workspace_id::text, 'global'), 0));
  select integrity_hash into prev from audit_events
    where workspace_id is not distinct from new.workspace_id order by occurred_at desc, id desc limit 1;
  new.prev_hash := prev;
  new.integrity_hash := encode(digest(concat_ws('|', prev, new.id, new.workspace_id, new.actor_id, new.action,
    new.target_type, new.target_id, new.result, new.reason_code, new.policy_epoch, new.occurred_at), 'sha256'), 'hex');
  return new;
end $$;
create trigger audit_events_chain before insert on audit_events for each row execute function app.audit_chain();

create or replace function app.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'table % is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;
create trigger audit_events_append_only before update or delete on audit_events for each row execute function app.forbid_mutation();
create trigger consent_events_append_only before update or delete on consent_events for each row execute function app.forbid_mutation();

create table outbox (
  id uuid primary key default uuidv7(),
  workspace_id uuid,
  aggregate_type text not null,
  aggregate_id uuid not null,
  event_type text not null,
  event_version int not null default 1,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  attempts int not null default 0,
  last_error text
);
create index outbox_unpublished on outbox (created_at) where published_at is null;

create table idempotency_keys (
  actor_id uuid not null,
  route text not null,
  key text not null,
  request_sha256 text not null,
  status int,
  response jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  primary key (actor_id, route, key)
);

-- Server-side kill switches and per-scope overrides of config/limits flags.
create table feature_flags (
  scope_type text not null check (scope_type in ('GLOBAL', 'WORKSPACE', 'SUBJECT', 'PROVIDER')),
  scope_id text not null default '*',
  flag text not null,
  enabled boolean not null,
  reason text,
  set_by uuid references accounts(id),
  updated_at timestamptz not null default now(),
  primary key (scope_type, scope_id, flag)
);

-- Membership/role helpers. SECURITY DEFINER so RLS policies can consult memberships without recursion.
create or replace function app.has_role(ws uuid, roles text[], subj uuid default null) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from memberships m
    where m.workspace_id = ws and m.account_id = app.current_account_id() and m.status = 'ACTIVE'
      and m.role = any(roles)
      and (m.subject_id is null or subj is null or m.subject_id = subj))
$$;

create or replace function app.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from memberships m
    where m.workspace_id = ws and m.account_id = app.current_account_id() and m.status = 'ACTIVE')
$$;

-- Content visibility: privileged subject roles see the workspace; viewers only their live audiences.
create or replace function app.can_see(ws uuid, subj uuid, aud uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select app.has_role(ws, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subj)
    or (aud is not null and exists (
      select 1 from audience_members am
      where am.audience_id = aud and am.account_id = app.current_account_id()
        and am.revoked_at is null and am.valid_from <= now() and (am.expires_at is null or am.expires_at > now())))
$$;

-- Bump the epoch in the same transaction as any security-relevant change. Sessions and jobs compare it.
create or replace function app.bump_policy_epoch(subj uuid, reason text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid; e bigint;
begin
  select workspace_id into ws from subjects where id = subj;
  if ws is null then raise exception 'unknown subject'; end if;
  -- Callers with a request or job scope may only bump subjects inside that scope; owner scripts set neither.
  if (app.current_account_id() is not null and not app.is_member(ws))
     or (app.job_workspace_id() is not null and ws <> app.job_workspace_id()) then
    raise exception 'not permitted' using errcode = 'insufficient_privilege';
  end if;
  update subjects set policy_epoch = policy_epoch + 1 where id = subj returning policy_epoch into e;
  update workspaces set policy_epoch = policy_epoch + 1 where id = ws;
  insert into outbox (workspace_id, aggregate_type, aggregate_id, event_type, payload)
    values (ws, 'subject', subj, 'policy_epoch.bumped', jsonb_build_object('epoch', e, 'reason', reason));
  return e;
end $$;
