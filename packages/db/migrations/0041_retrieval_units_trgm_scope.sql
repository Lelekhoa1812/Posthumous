-- 0041 scope trigram GIN index on retrieval_units by (subject_id, snapshot_id).
-- Applied migrations (0004, 0039) are not edited.
-- At 10k snapshot scale, Postgres skips BitmapAnd(retrieval_units_scope, retrieval_units_trgm)
-- and scans retrieval_units_trgm globally across all subjects before filtering, rechecking
-- word_similarity against unrelated rows (~150 ms). A composite btree_gin index scopes postings
-- inside the GIN index to (subject_id, snapshot_id) for ACTIVE units (~1 ms) while keeping the
-- retrieval_units_trgm* prefix expected by retrieval plan diagnostics.
-- Policies are unchanged, so this migration does not bump policy_epoch.

create extension if not exists btree_gin;

create index if not exists retrieval_units_trgm_scope
  on retrieval_units
  using gin (subject_id, snapshot_id, (app.search_norm(text)) gin_trgm_ops)
  where state = 'ACTIVE';

drop index if exists retrieval_units_trgm;

analyze retrieval_units;
