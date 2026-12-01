-- 0005 conversation sessions and turns, model runs, replicas, quotas, export/erasure, misuse reports.

create table sessions (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  viewer_id uuid not null references accounts(id),
  snapshot_id uuid,
  policy_epoch bigint not null,
  requested_mode text not null check (requested_mode in ('ARCHIVE', 'PREVIEW', 'MEMORIAL_TEXT', 'MEMORIAL_VOICE', 'MEMORIAL_VIDEO')),
  effective_mode text not null check (effective_mode in ('ARCHIVE', 'PREVIEW', 'MEMORIAL_TEXT', 'MEMORIAL_VOICE', 'MEMORIAL_VIDEO', 'NEUTRAL')),
  state text not null default 'ACTIVE' check (state in ('ACTIVE', 'SUSPENDED', 'CLOSED', 'EXPIRED')),
  close_reason text,
  generation_id int not null default 0,
  summary text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  closed_at timestamptz,
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, snapshot_id) references snapshots(workspace_id, id)
);
create index sessions_viewer on sessions (viewer_id, state);
create index sessions_subject_active on sessions (subject_id) where state = 'ACTIVE';

-- One row per turn; (session_id, request_id) makes a retried submission return the stored result, never re-run.
create table turns (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  session_id uuid not null,
  seq int not null,
  request_id text not null,
  generation_id int not null,
  input_text text,
  output_envelope jsonb,
  response_class text check (response_class in ('ANSWER', 'PARTIAL', 'ABSTAIN', 'BLOCK', 'ORIGINAL_PLAYBACK', 'NEUTRAL')),
  evidence_manifest jsonb not null default '[]'::jsonb,
  stage_timings jsonb not null default '{}'::jsonb,
  model_run_ids uuid[] not null default '{}',
  policy_epoch bigint not null,
  state text not null default 'PROCESSING' check (state in ('PROCESSING', 'COMMITTED', 'CANCELLED', 'FAILED', 'OUTCOME_UNKNOWN')),
  error_code text,
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  unique (session_id, request_id),
  unique (session_id, seq),
  foreign key (workspace_id, session_id) references sessions(workspace_id, id)
);

-- Model calls: metadata only (no prompt or output text). Content stays in turns under retention policy.
create table model_runs (
  id uuid primary key default uuidv7(),
  workspace_id uuid,
  subject_id uuid,
  task text not null,
  provider text not null,
  model text not null,
  key_fingerprint text,
  prompt_version text,
  config_sha256 text not null,
  input_manifest_sha256 text,
  status text not null check (status in ('OK', 'SCHEMA_INVALID', 'FAILED', 'CANCELLED', 'TIMEOUT')),
  attempts int not null default 1,
  latency_ms int,
  ttft_ms int,
  input_tokens int,
  output_tokens int,
  error_class text,
  created_at timestamptz not null default now()
);
create index model_runs_time on model_runs (created_at);

create table replicas (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  modality text not null check (modality in ('VOICE', 'FACE')),
  provider_id text not null,
  opaque_provider_ref text,
  consent_version int not null,
  source_manifest_sha256 text,
  artifact_ref text,
  state text not null default 'DISABLED' check (state in ('DISABLED', 'ELIGIBILITY_PENDING', 'PROVISIONING', 'VALIDATING', 'APPROVED',
    'ACTIVE', 'SUSPENDED', 'DELETING', 'DELETED', 'FAILED')),
  eval_run_id uuid,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

-- Reservation ledger: reserve before expensive work, reconcile by idempotent key, expire abandoned holds.
create table quota_ledger (
  id uuid primary key default uuidv7(),
  workspace_id uuid,
  subject_id uuid,
  account_id uuid,
  resource text not null,
  units numeric not null,
  state text not null check (state in ('RESERVED', 'COMMITTED', 'RELEASED', 'EXPIRED')),
  idempotency_key text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index quota_ledger_window on quota_ledger (account_id, resource, created_at);

create table exports (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  requester_id uuid not null references accounts(id),
  scope_manifest jsonb not null,
  state text not null default 'REQUESTED' check (state in ('REQUESTED', 'BUILDING', 'READY', 'EXPIRED', 'FAILED', 'REVOKED')),
  blob_id uuid,
  manifest_sha256 text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, blob_id) references blobs(workspace_id, id)
);

create table erasure_requests (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  requester_id uuid not null references accounts(id),
  scope text not null check (scope in ('ASSET', 'SUBJECT')),
  target_id uuid not null,
  state text not null default 'REQUESTED' check (state in ('REQUESTED', 'ACCESS_DENIED', 'PURGING', 'PURGE_PENDING', 'COMPLETED', 'FAILED')),
  confirmed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

create table erasure_tasks (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  erasure_request_id uuid not null,
  subject_id uuid not null,
  target_type text not null,
  target_id text not null,
  provider_ref text,
  state text not null default 'PENDING' check (state in ('PENDING', 'DONE', 'PURGE_PENDING', 'FAILED', 'HELD')),
  proof_ref text,
  attempts int not null default 0,
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, erasure_request_id) references erasure_requests(workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);

-- Minimal non-content ledger that prevents restored backups from resurrecting erased data.
create table deletion_ledger (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid,
  target_type text not null,
  target_id uuid not null,
  content_sha256 text,
  erased_at timestamptz not null default now(),
  unique (target_type, target_id)
);

create table misuse_reports (
  id uuid primary key default uuidv7(),
  workspace_id uuid,
  subject_id uuid,
  session_id uuid,
  turn_id uuid,
  reporter_id uuid not null references accounts(id),
  category text not null check (category in ('UNSAFE', 'INACCURATE', 'IMPERSONATION', 'PRIVACY', 'OTHER')),
  note text check (length(note) <= 2000),
  state text not null default 'OPEN' check (state in ('OPEN', 'TRIAGED', 'RESOLVED')),
  created_at timestamptz not null default now()
);
