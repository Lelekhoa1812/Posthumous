-- 0004 claims graph, events, persona/style, snapshots, retrieval units and versioned embeddings.

create table claims (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  subject_entity_id uuid not null,
  predicate text not null,
  object_json jsonb not null,
  valid_from date,
  valid_to date,
  event_time_precision text not null default 'UNKNOWN' check (event_time_precision in ('UNKNOWN', 'DECADE', 'YEAR', 'MONTH', 'DAY')),
  assertion_kind text not null check (assertion_kind in ('SUBJECT_DIRECT', 'THIRD_PARTY', 'DOCUMENTED', 'INFERRED')),
  polarity text not null default 'POSITIVE' check (polarity in ('POSITIVE', 'NEGATIVE')),
  modality text not null default 'ASSERTED' check (modality in ('ASSERTED', 'BELIEF', 'HEARSAY', 'HYPOTHETICAL', 'UNKNOWN')),
  confidence_json jsonb not null default '{}'::jsonb,
  sensitivity text not null default 'NORMAL' check (sensitivity in ('NORMAL', 'RESTRICTED', 'HIGH_RISK')),
  review_state text not null default 'PENDING' check (review_state in ('PENDING', 'APPROVED', 'REJECTED', 'RESTRICTED')),
  statement text not null,
  version int not null default 1,
  supersedes_id uuid,
  audience_id uuid,
  extraction_model_run_id uuid,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, subject_entity_id) references person_entities(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id),
  foreign key (workspace_id, supersedes_id) references claims(workspace_id, id)
);
create index claims_subject_review on claims (subject_id, review_state);
create index claims_predicate on claims (subject_id, subject_entity_id, predicate);

create table claim_evidence (
  workspace_id uuid not null,
  claim_id uuid not null,
  segment_id uuid not null,
  role text not null check (role in ('supports', 'contradicts', 'context_only')),
  quote text,
  quote_char_start int,
  quote_char_end int,
  reviewer_id uuid references accounts(id),
  primary key (claim_id, segment_id, role),
  foreign key (workspace_id, claim_id) references claims(workspace_id, id),
  foreign key (workspace_id, segment_id) references segments(workspace_id, id)
);
create index claim_evidence_segment on claim_evidence (segment_id);

create table claim_edges (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  claim_id uuid not null,
  other_claim_id uuid not null,
  type text not null check (type in ('CONTRADICTS', 'SUPPORTS', 'DUPLICATE_OF', 'REFINES', 'SUPERSEDES')),
  review_state text not null default 'PENDING' check (review_state in ('PENDING', 'APPROVED', 'REJECTED', 'RESTRICTED')),
  rationale text,
  check (claim_id <> other_claim_id),
  unique (claim_id, other_claim_id, type),
  foreign key (workspace_id, claim_id) references claims(workspace_id, id),
  foreign key (workspace_id, other_claim_id) references claims(workspace_id, id)
);

create table events (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  event_type text not null,
  title text not null,
  date_from date,
  date_to date,
  date_precision text not null default 'UNKNOWN' check (date_precision in ('UNKNOWN', 'DECADE', 'YEAR', 'MONTH', 'DAY')),
  place_entity_id uuid,
  review_state text not null default 'PENDING' check (review_state in ('PENDING', 'APPROVED', 'REJECTED', 'RESTRICTED')),
  audience_id uuid,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, place_entity_id) references person_entities(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);

create table event_claims (
  workspace_id uuid not null,
  event_id uuid not null,
  claim_id uuid not null,
  primary key (event_id, claim_id),
  foreign key (workspace_id, event_id) references events(workspace_id, id),
  foreign key (workspace_id, claim_id) references claims(workspace_id, id)
);

create table entity_aliases (
  workspace_id uuid not null,
  entity_id uuid not null,
  alias text not null,
  language text,
  evidence_segment_id uuid,
  state text not null default 'PENDING' check (state in ('PENDING', 'APPROVED', 'REJECTED')),
  primary key (entity_id, alias),
  foreign key (workspace_id, entity_id) references person_entities(workspace_id, id),
  foreign key (workspace_id, evidence_segment_id) references segments(workspace_id, id)
);

create table persona_versions (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  relationship_scope uuid,
  locale text not null,
  style_json jsonb not null,
  evidence_manifest jsonb not null,
  consent_version int not null,
  model_version text not null,
  state text not null default 'DRAFT' check (state in ('DRAFT', 'APPROVED', 'RETIRED', 'REVOKED')),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, relationship_scope) references audiences(workspace_id, id)
);

create table embedding_models (
  id text primary key,
  provider text not null,
  model text not null,
  dimensions int not null check (dimensions between 64 and 4096),
  distance text not null default 'cosine',
  revision text not null,
  state text not null default 'ACTIVE' check (state in ('ACTIVE', 'RETIRED')),
  created_at timestamptz not null default now()
);

create table snapshots (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  version int not null,
  manifest_sha256 text,
  manifest_blob_id uuid,
  manifest jsonb,
  policy_version text not null,
  persona_version_id uuid,
  embedding_model_id text references embedding_models(id),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'EVALUATING', 'APPROVED', 'PUBLISHED', 'RETIRED', 'REVOKED')),
  eval_run_id uuid,
  approved_by uuid references accounts(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (subject_id, version),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, persona_version_id) references persona_versions(workspace_id, id),
  foreign key (workspace_id, manifest_blob_id) references blobs(workspace_id, id)
);
create unique index snapshots_one_published on snapshots (subject_id) where status = 'PUBLISHED';
alter table subjects add constraint subjects_active_snapshot_fk foreign key (workspace_id, active_snapshot_id) references snapshots(workspace_id, id);

create table snapshot_members (
  workspace_id uuid not null,
  snapshot_id uuid not null,
  object_type text not null check (object_type in ('SEGMENT', 'CLAIM', 'EVENT', 'PERSONA', 'RELATIONSHIP', 'ENTITY')),
  object_id uuid not null,
  object_version int not null,
  primary key (snapshot_id, object_type, object_id),
  foreign key (workspace_id, snapshot_id) references snapshots(workspace_id, id)
);

create table retrieval_units (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  subject_id uuid not null,
  snapshot_id uuid not null,
  unit_kind text not null check (unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'EVENT', 'CAPTURE_ANSWER')),
  source_segment_ids uuid[] not null,
  claim_ids uuid[] not null default '{}',
  text text not null,
  language text,
  audience_id uuid,
  time_from date,
  time_to date,
  authored_by_subject boolean not null default false,
  state text not null default 'ACTIVE' check (state in ('ACTIVE', 'TOMBSTONED')),
  search_tsv tsvector generated always as (to_tsvector('simple', app.search_norm(text))) stored,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  foreign key (workspace_id, snapshot_id) references snapshots(workspace_id, id),
  foreign key (workspace_id, audience_id) references audiences(workspace_id, id)
);
create index retrieval_units_scope on retrieval_units (subject_id, snapshot_id, state, audience_id);
create index retrieval_units_tsv on retrieval_units using gin (search_tsv);
create index retrieval_units_trgm on retrieval_units using gin (app.search_norm(text) gin_trgm_ops);
create index retrieval_units_segments on retrieval_units using gin (source_segment_ids);

-- Untyped vector column: each embedding model gets its own partial HNSW index on a dimension cast,
-- so re-embedding builds a parallel index and vector spaces never mix.
create table unit_embeddings (
  workspace_id uuid not null,
  unit_id uuid not null,
  embedding_model_id text not null references embedding_models(id),
  embedding vector not null,
  created_at timestamptz not null default now(),
  primary key (unit_id, embedding_model_id),
  foreign key (workspace_id, unit_id) references retrieval_units(workspace_id, id) on delete cascade
);

create table eval_runs (
  id uuid primary key default uuidv7(),
  workspace_id uuid,
  snapshot_id uuid,
  component text not null,
  dataset_version text not null,
  config_sha256 text not null,
  metrics_json jsonb not null,
  gate_result text not null check (gate_result in ('PASS', 'FAIL', 'NOT_MEASURED')),
  report_ref text,
  created_at timestamptz not null default now()
);
