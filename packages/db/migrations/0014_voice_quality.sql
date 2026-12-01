-- Clone quality metrics (round-trip error rates per probe, no audio or transcripts) and the languages the vendor detected.
alter table replicas
  add column quality jsonb,
  add column languages text[] not null default '{}'::text[],
  add constraint replicas_quality_object check (quality is null or jsonb_typeof(quality) = 'object'),
  add constraint replicas_languages_bounded check (cardinality(languages) <= 16);
