-- 0016 embedding models for retrieval units (ADR 0006). Both NIM Nemotron 3.5 models emit 2048 dimensions here,
-- stored as halfvec in a partial HNSW index per model so vector spaces never mix. Retrieval evaluation picks the active one.

insert into embedding_models (id, provider, model, dimensions, distance, revision) values
  ('nim-nemotron-3.5-embed-1b-2048', 'nim', 'nvidia/nemotron-3.5-embed-1b', 2048, 'cosine', '2026-12-01'),
  ('nim-nemotron-3.5-embed-8b-2048', 'nim', 'nvidia/nemotron-3.5-embed-8b', 2048, 'cosine', '2026-12-01')
on conflict (id) do nothing;

create index unit_embeddings_nim_1b_2048 on unit_embeddings
  using hnsw ((embedding::halfvec(2048)) halfvec_cosine_ops)
  where embedding_model_id = 'nim-nemotron-3.5-embed-1b-2048';

create index unit_embeddings_nim_8b_2048 on unit_embeddings
  using hnsw ((embedding::halfvec(2048)) halfvec_cosine_ops)
  where embedding_model_id = 'nim-nemotron-3.5-embed-8b-2048';

-- A vector whose width differs from its model's registered width is rejected before it can reach an index.
create or replace function app.check_embedding_dims() returns trigger
language plpgsql as $$
declare expected int;
begin
  select dimensions into expected from embedding_models where id = new.embedding_model_id and state = 'ACTIVE';
  if expected is null then
    raise exception 'embedding model % is not active', new.embedding_model_id using errcode = 'check_violation';
  end if;
  if vector_dims(new.embedding) <> expected then
    raise exception 'embedding has % dimensions, model % expects %', vector_dims(new.embedding), new.embedding_model_id, expected
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger unit_embeddings_dims before insert or update on unit_embeddings
  for each row execute function app.check_embedding_dims();
