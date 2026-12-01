-- 0003 blobs, uploads, assets, derivatives, segments, review, durable jobs, guided capture.
-- Originals are never modified: object keys are immutable (no overwrite), sha256 is computed server-side.

create table blobs (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  bucket text not null,
  object_key text not null,
  version_id text,
  sha256 text,
  size_bytes bigint,
  mime text,
  sniffed_mime text,
  kms_key_ref text,
  storage_region text not null default 'aws-us-east-2',
  state text not null default 'PENDING' check (state in ('PENDING', 'QUARANTINED', 'AVAILABLE', 'RESTRICTED', 'PURGE_PENDING', 'PURGED')),
  deletion_due_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (bucket, object_key)
);

create table assets (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  uploader_id uuid not null references accounts(id),
  kind text not null check (kind in ('AUDIO', 'VIDEO', 'IMAGE', 'DOCUMENT', 'TEXT', 'EMAIL', 'CHAT_EXPORT', 'DATA', 'CAPTURE_RESPONSE', 'OTHER')),
  original_blob_id uuid,
  source_origin text not null default 'UPLOAD' check (source_origin in ('UPLOAD', 'GUIDED_CAPTURE', 'ARCHIVE_MEMBER', 'FIXTURE')),
  original_filename text,
  declared_purpose text not null default 'archive',
  rights_assertion text not null,
  source_date_text text,
  source_date_from date,
  source_date_to date,
  rights_state text not null default 'ASSERTED' check (rights_state in ('ASSERTED', 'VERIFIED', 'DISPUTED', 'RESTRICTED')),
  audience_id uuid,
  state text not null default 'UPLOADING' check (state in ('UPLOADING', 'QUARANTINED', 'SCANNED', 'PROCESSING', 'REVIEW_REQUIRED',
    'APPROVED', 'REJECTED', 'SUPERSEDED', 'RESTRICTED', 'DELETION_PENDING', 'DELETED', 'FAILED')),
  failure_code text,
  content_sha256 text,
  parent_asset_id uuid,
  retention_class text not null default 'STANDARD',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, original_blob_id) references blobs(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id),
  foreign key (workspace_id, parent_asset_id) references assets(workspace_id, id)
);
create trigger assets_touch before update on assets for each row execute function app.touch_updated_at();
create index assets_subject_state on assets (subject_id, state, created_at desc);
create index assets_hash on assets (workspace_id, content_sha256);

create table uploads (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  asset_id uuid not null,
  blob_id uuid not null,
  s3_upload_id text,
  part_size_bytes bigint not null,
  expected_bytes bigint not null check (expected_bytes > 0),
  declared_mime text not null,
  state text not null default 'OPEN' check (state in ('OPEN', 'COMPLETING', 'COMPLETED', 'ABORTED', 'EXPIRED')),
  created_by uuid not null references accounts(id),
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, asset_id) references assets(workspace_id, id),
  foreign key (workspace_id, blob_id) references blobs(workspace_id, id)
);

create table asset_versions (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  asset_id uuid not null,
  version int not null,
  metadata_json jsonb not null default '{}'::jsonb,
  processing_status text not null default 'PENDING',
  created_at timestamptz not null default now(),
  unique (asset_id, version),
  foreign key (workspace_id, asset_id) references assets(workspace_id, id)
);

create table derivatives (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  asset_id uuid not null,
  parent_derivative_id uuid,
  blob_id uuid,
  kind text not null check (kind in ('TRANSCRIPT', 'TEXT_EXTRACT', 'OCR', 'METADATA', 'THUMBNAIL', 'PROXY', 'ENHANCED_AUDIO', 'TRANSLATION', 'IMPORT_REPORT')),
  pipeline_version text not null,
  model_run_id uuid,
  params_sha256 text not null,
  quality_json jsonb not null default '{}'::jsonb,
  synthetic_flag boolean not null default false,
  status text not null default 'PENDING' check (status in ('PENDING', 'COMPLETE', 'PARTIAL', 'FAILED', 'SUPERSEDED', 'RESTRICTED', 'DELETED')),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (asset_id, kind, pipeline_version, params_sha256),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, asset_id) references assets(workspace_id, id),
  foreign key (workspace_id, blob_id) references blobs(workspace_id, id),
  foreign key (workspace_id, parent_derivative_id) references derivatives(workspace_id, id)
);

create table speaker_clusters (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  asset_id uuid not null,
  local_label text not null,
  attributed_person_id uuid,
  review_state text not null default 'PENDING' check (review_state in ('PENDING', 'APPROVED', 'REJECTED', 'RESTRICTED')),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, asset_id) references assets(workspace_id, id),
  foreign key (workspace_id, attributed_person_id) references person_entities(workspace_id, id)
);

create table segments (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  derivative_id uuid not null,
  asset_id uuid not null,
  version int not null default 1,
  kind text not null check (kind in ('UTTERANCE', 'PARAGRAPH', 'PAGE_REGION', 'MESSAGE', 'CAPTION', 'OCR_LINE', 'CAPTURE_ANSWER')),
  seq int not null,
  start_ms int,
  end_ms int,
  page int,
  bbox jsonb,
  char_start int,
  char_end int,
  native_text text,
  normalized_text text,
  language_spans jsonb not null default '[]'::jsonb,
  speaker_cluster_id uuid,
  speaker_label text,
  attributed_person_id uuid,
  attribution_state text not null default 'UNVERIFIED' check (attribution_state in ('UNVERIFIED', 'PROPOSED', 'CONFIRMED', 'UNKNOWN', 'THIRD_PARTY')),
  authored_by_subject boolean not null default false,
  quality_json jsonb not null default '{}'::jsonb,
  audience_id uuid,
  review_state text not null default 'PENDING' check (review_state in ('PENDING', 'APPROVED', 'REJECTED', 'RESTRICTED')),
  supersedes_id uuid,
  search_tsv tsvector generated always as (to_tsvector('simple', app.search_norm(coalesce(normalized_text, native_text)))) stored,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  check (end_ms is null or start_ms is null or end_ms >= start_ms),
  check (char_end is null or char_start is null or char_end >= char_start),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, derivative_id) references derivatives(workspace_id, id),
  foreign key (workspace_id, asset_id) references assets(workspace_id, id),
  foreign key (workspace_id, speaker_cluster_id) references speaker_clusters(workspace_id, id),
  foreign key (workspace_id, attributed_person_id) references person_entities(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id),
  foreign key (workspace_id, supersedes_id) references segments(workspace_id, id)
);
create index segments_asset on segments (asset_id, seq);
create index segments_subject_review on segments (subject_id, review_state);
create index segments_tsv on segments using gin (search_tsv);
create index segments_trgm on segments using gin (app.search_norm(native_text) gin_trgm_ops);

create table biometric_refs (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  modality text not null check (modality in ('VOICE', 'FACE')),
  restricted_blob_id uuid,
  consent_version int not null,
  model_version text,
  state text not null default 'PENDING' check (state in ('PENDING', 'ACTIVE', 'REVOKED', 'PURGE_PENDING', 'PURGED')),
  retention_due_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, restricted_blob_id) references blobs(workspace_id, id)
);

create table review_items (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  target_type text not null check (target_type in ('ASSET', 'SEGMENT', 'CLAIM', 'ENTITY_MERGE', 'SPEAKER', 'CONFLICT', 'STYLE')),
  target_id uuid not null,
  reason text not null,
  priority int not null default 3,
  state text not null default 'OPEN' check (state in ('OPEN', 'ASSIGNED', 'RESOLVED', 'CANCELLED')),
  assignee_id uuid references accounts(id),
  decision text check (decision in ('APPROVE', 'REJECT', 'RESTRICT', 'CORRECT')),
  decision_note text,
  reviewer_id uuid references accounts(id),
  version int not null default 1,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);
create index review_items_open on review_items (subject_id, state, priority) where state in ('OPEN', 'ASSIGNED');
create unique index review_items_one_open on review_items (target_type, target_id) where state in ('OPEN', 'ASSIGNED');

-- Durable job ledger. Workflow runs reference it; idempotency key = (asset_version, stage, pipeline_version, config hash).
create table workflow_jobs (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid,
  type text not null,
  idempotency_key text not null unique,
  workflow_run_id text,
  state text not null default 'PENDING' check (state in ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED_RETRYABLE', 'FAILED_PERMANENT', 'POLICY_HOLD', 'CANCELLED', 'DEAD_LETTER')),
  attempts int not null default 0,
  progress jsonb not null default '{}'::jsonb,
  error_code text,
  policy_epoch bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);
create trigger workflow_jobs_touch before update on workflow_jobs for each row execute function app.touch_updated_at();
create index workflow_jobs_state on workflow_jobs (state, updated_at);

create table capture_sessions (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  prompt_pack text not null,
  locale text not null default 'en',
  state text not null default 'OPEN' check (state in ('OPEN', 'PAUSED', 'COMPLETED', 'ABANDONED')),
  progress jsonb not null default '{}'::jsonb,
  created_by uuid not null references accounts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id)
);
create trigger capture_sessions_touch before update on capture_sessions for each row execute function app.touch_updated_at();

create table capture_responses (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  capture_session_id uuid not null,
  prompt_id text not null,
  prompt_text text not null,
  response_text text,
  asset_id uuid,
  audience_id uuid,
  skipped boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, capture_session_id) references capture_sessions(workspace_id, id),
  foreign key (workspace_id, asset_id) references assets(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);
