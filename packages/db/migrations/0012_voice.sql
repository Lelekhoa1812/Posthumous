-- 0012 voice cloning and speech (ADR 0007): replica lifecycle guarded in the database, voice samples,
-- and a metadata-only speech usage ledger. No audio, transcript or text is stored in the ledger.

-- ---------- replicas ----------

alter table replicas
  add column created_by uuid references accounts(id),
  add column display_name text check (char_length(display_name) between 1 and 80),
  add column language text check (language in ('en', 'vi', 'multi')),
  add column failure_code text check (failure_code ~ '^[a-z0-9_]{1,64}$'),
  add column updated_at timestamptz not null default now();

alter table replicas add constraint replicas_workspace_id_key unique (workspace_id, id);

-- Mirrors the replica machine in @posthumous/core (transition.ts). Provisioning needs active consent at the
-- version recorded on the replica; activation, suspension and deletion bump the subject policy epoch.
create or replace function app.replicas_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare f text := old.state; t text := new.state; ok boolean;
begin
  if tg_op = 'INSERT' then
    if new.state <> 'DISABLED' or new.opaque_provider_ref is not null then
      raise exception 'replicas start DISABLED without a provider reference' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.workspace_id is distinct from old.workspace_id or new.subject_id is distinct from old.subject_id
     or new.modality is distinct from old.modality or new.provider_id is distinct from old.provider_id
     or new.consent_version is distinct from old.consent_version then
    raise exception 'replica scope, modality, provider and consent version are immutable' using errcode = 'check_violation';
  end if;
  if new.opaque_provider_ref is distinct from old.opaque_provider_ref
     and not (f = 'PROVISIONING' and t = 'VALIDATING' and old.opaque_provider_ref is null)
     and not (f = 'DELETING' and t = 'DELETED') then
    raise exception 'provider reference is set when provisioning finishes and cleared on deletion' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  if t is not distinct from f then
    return new;
  end if;
  ok := (f, t) in (('DISABLED', 'ELIGIBILITY_PENDING'), ('ELIGIBILITY_PENDING', 'PROVISIONING'), ('PROVISIONING', 'VALIDATING'),
    ('PROVISIONING', 'FAILED'), ('VALIDATING', 'FAILED'), ('VALIDATING', 'APPROVED'), ('APPROVED', 'ACTIVE'),
    ('ACTIVE', 'SUSPENDED'), ('FAILED', 'ELIGIBILITY_PENDING'), ('SUSPENDED', 'DELETING'), ('FAILED', 'DELETING'),
    ('DISABLED', 'DELETING'), ('ELIGIBILITY_PENDING', 'DELETING'), ('APPROVED', 'DELETING'), ('DELETING', 'DELETED'));
  if not ok then
    raise exception 'replica transition % -> % not allowed', f, t using errcode = 'check_violation';
  end if;
  if t = 'PROVISIONING' and not exists (
      select 1 from consent_state c
      where c.subject_id = new.subject_id
        and c.purpose = case new.modality when 'VOICE' then 'voice_replica' else 'face_replica' end
        and c.state = 'ACTIVE' and c.version = new.consent_version) then
    raise exception 'replica provisioning requires active consent at the recorded version' using errcode = 'check_violation';
  end if;
  if t in ('ACTIVE', 'SUSPENDED', 'DELETING') then
    perform app._bump_epoch(new.subject_id, 'replica.' || lower(t));
  end if;
  insert into outbox (workspace_id, aggregate_type, aggregate_id, event_type, payload)
    values (new.workspace_id, 'replica', new.id, 'replica.state_changed', jsonb_build_object('from', f, 'to', t));
  if t in ('SUSPENDED', 'DELETING') then
    perform app._suspend_sessions(new.workspace_id, new.subject_id, null, 'replica.' || lower(t));
  end if;
  return new;
end $$;
create trigger replicas_guard before insert or update on replicas for each row execute function app.replicas_guard();
revoke execute on function app.replicas_guard() from public;

-- Revoked or expired replica consent stops every replica of that modality: ACTIVE suspends, in-flight provisioning
-- fails with consent_revoked, then everything not yet deleted starts deletion. The outbox events drive provider-side
-- deletion; a provisioning job that finishes later finds DELETING and must delete what it created.
create or replace function app.replica_consent_stop() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare modality_name text;
begin
  if new.state not in ('REVOKED', 'EXPIRED') or new.purpose not in ('voice_replica', 'face_replica') then
    return null;
  end if;
  modality_name := case new.purpose when 'voice_replica' then 'VOICE' else 'FACE' end;
  update replicas set state = 'SUSPENDED'
    where subject_id = new.subject_id and modality = modality_name and state = 'ACTIVE';
  update replicas set state = 'FAILED', failure_code = 'consent_revoked'
    where subject_id = new.subject_id and modality = modality_name and state in ('PROVISIONING', 'VALIDATING');
  update replicas set state = 'DELETING'
    where subject_id = new.subject_id and modality = modality_name
      and state in ('DISABLED', 'ELIGIBILITY_PENDING', 'APPROVED', 'FAILED', 'SUSPENDED');
  return null;
end $$;
create trigger replica_consent_stop after insert or update on consent_state for each row execute function app.replica_consent_stop();
revoke execute on function app.replica_consent_stop() from public;

-- ---------- voice samples ----------

create table voice_samples (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  replica_id uuid,
  uploaded_by uuid not null references accounts(id),
  source text not null check (source in ('RECORDED', 'UPLOADED')),
  object_key text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bigint not null check (bytes > 0),
  duration_ms int not null check (duration_ms > 0),
  sample_rate int not null check (sample_rate between 8000 and 96000),
  metrics jsonb not null,
  status text not null default 'ACCEPTED' check (status in ('ACCEPTED', 'REJECTED', 'DELETED')),
  reject_reason text check (reject_reason ~ '^[a-z0-9_]{1,64}$'),
  transcript text,
  transcript_language text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (subject_id, sha256),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, replica_id) references replicas(workspace_id, id)
);
create index voice_samples_subject on voice_samples (subject_id, created_at);

-- ---------- speech usage ledger (metadata only) ----------

create table speech_usage (
  id uuid primary key default uuidv7(),
  workspace_id uuid references workspaces(id),
  account_id uuid references accounts(id),
  provider text not null check (provider ~ '^[a-z0-9_]{1,32}$'),
  key_fp text not null check (key_fp ~ '^[0-9a-f]{12}$'),
  feature text not null check (feature in ('stt_batch', 'stt_realtime', 'tts', 'voice_clone', 'voice_delete', 'capability')),
  units numeric not null check (units >= 0),
  unit_kind text not null check (unit_kind in ('audio_seconds', 'characters', 'credits', 'requests')),
  status text not null check (status in ('OK', 'ERROR', 'QUOTA', 'RATE_LIMITED', 'AUTH')),
  request_id text check (char_length(request_id) <= 128),
  created_at timestamptz not null default now()
);
create index speech_usage_key_window on speech_usage (provider, key_fp, created_at);
create index speech_usage_workspace_window on speech_usage (workspace_id, created_at);

-- ---------- row-level security ----------

-- Replicas: members read; only the subject or workspace owner creates one; governing roles change state.
drop policy app_member on replicas;
create policy app_select on replicas for select to posthumous_app using (app.is_member(workspace_id));
create policy app_insert on replicas for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id) and created_by = app.current_account_id());
create policy app_update on replicas for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

grant select, insert, update, delete on voice_samples to posthumous_app, posthumous_worker;
grant select, insert on speech_usage to posthumous_app, posthumous_worker;

alter table voice_samples enable row level security;
alter table voice_samples force row level security;
alter table speech_usage enable row level security;
alter table speech_usage force row level security;

create policy app_member on voice_samples for all to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id) and uploaded_by = app.current_account_id());
create policy worker_scope on voice_samples to posthumous_worker
  using (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id = app.job_subject_id()))
  with check (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id = app.job_subject_id()));

create policy app_insert on speech_usage for insert to posthumous_app
  with check ((account_id is null or account_id = app.current_account_id()) and (workspace_id is null or app.is_member(workspace_id)));
create policy app_select on speech_usage for select to posthumous_app
  using (workspace_id is not null and app.has_role(workspace_id, array['OWNER', 'TRUST_OPERATOR']));
create policy worker_scope on speech_usage to posthumous_worker
  using (workspace_id = app.job_workspace_id()) with check (workspace_id = app.job_workspace_id());
