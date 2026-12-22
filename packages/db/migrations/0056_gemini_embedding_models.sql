-- 0056 Gemini embedding models. NVIDIA retired or degraded both Nemotron embed functions (HTTP 400 DEGRADED, 410 Gone, from
-- 2026-12-20), which left retrieval without vectors. Gemini embeds natively at 2048 dimensions, so it uses the same halfvec(2048)
-- index shape as the Nemotron models: one partial HNSW index per model, so vector spaces never mix. A snapshot is built and queried
-- with one model; existing snapshots keep their Nemotron vectors until they are rebuilt.

insert into embedding_models (id, provider, model, dimensions, distance, revision) values
  ('gemini-embedding-001-2048', 'gemini', 'gemini-embedding-001', 2048, 'cosine', '2026-12-20'),
  ('gemini-embedding-2-2048', 'gemini', 'gemini-embedding-2', 2048, 'cosine', '2026-12-20')
on conflict (id) do nothing;

create index unit_embeddings_gemini_001_2048 on unit_embeddings
  using hnsw ((embedding::halfvec(2048)) halfvec_cosine_ops)
  where embedding_model_id = 'gemini-embedding-001-2048';

create index unit_embeddings_gemini_2_2048 on unit_embeddings
  using hnsw ((embedding::halfvec(2048)) halfvec_cosine_ops)
  where embedding_model_id = 'gemini-embedding-2-2048';
