-- 0021 retrieval candidates.
-- The 0018 select policy calls app.can_read_answer_unit, which is security definer and does not inline.
-- That barrier ran before the GIN and HNSW indexes, so a 10k snapshot scanned every row.
-- This function is owned by the migration owner (bypassrls). It applies the same predicate in its own
-- WHERE: ACTIVE rows, the caller's snapshot, and app.can_read_answer_unit (steward or listener grant).
-- The caller is app.current_account_id(). There is no account id and no audience list parameter.
-- Returned rows are ids and per-leg scores only. The index probes are not the authorization boundary.
-- Policies are unchanged, so this migration does not bump policy_epoch.
-- posthumous_worker does not retrieve, so it is not granted execute.

alter table retrieval_units
  add column search_tsv_tone tsvector
  generated always as (to_tsvector('simple', text)) stored;

create index retrieval_units_tsv_tone on retrieval_units using gin (search_tsv_tone);

create or replace function app.retrieve_candidates(
  p_workspace uuid,
  p_subject uuid,
  p_snapshot uuid,
  p_model text,
  p_query text,
  p_vector text,
  p_limit int
) returns table (unit_id uuid, path_name text, score float8)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit int;
  v_over int;
  v_tone boolean;
  v_model_ok boolean;
  v_vector_ok boolean;
begin
  if app.current_account_id() is null then
    return;
  end if;
  if p_workspace is null or p_subject is null or p_snapshot is null then
    return;
  end if;

  v_limit := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_over := least(v_limit * 4, 400);
  v_model_ok := p_model is not null and p_model ~ '^[a-z0-9][a-z0-9._-]{0,80}$';
  v_vector_ok := v_model_ok
    and p_vector is not null
    and char_length(p_vector) between 3 and 80000
    and p_vector ~ '^\[[0-9eE+.,[:space:]-]+\]$';
  v_tone := p_query is not null and lower(p_query) ~ '[ăâêôơưđáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]';

  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  perform set_config('hnsw.ef_search', '100', true);
  perform set_config('pg_trgm.word_similarity_threshold', '0.3', true);

  if p_query is not null and btrim(p_query) <> '' then
    if v_tone then
      return query execute $tone$
        with norm as (
          select lower($1) as q
        ),
        or_src as (
          select (
            select string_agg(lexeme, ' | ' order by ord)
            from (
              select tok as lexeme, min(ord) as ord
              from (
                select left(tok, 64) as tok, row_number() over () as ord
                from norm
                cross join lateral regexp_split_to_table(norm.q, '[^[:alnum:]]+') as tok
              ) split
              where char_length(tok) >= 2
              group by tok
              order by min(ord)
              limit 32
            ) terms
          ) as expr
        ),
        q as (
          select
            websearch_to_tsquery('simple', norm.q) as and_q,
            case when or_src.expr is null then null::tsquery else to_tsquery('simple', or_src.expr) end as or_q
          from norm, or_src
        ),
        hits as (
          select
            u.id, u.workspace_id, u.subject_id, u.snapshot_id, u.state, u.unit_kind, u.audience_id, u.sensitivity,
            case
              when q.and_q <> ''::tsquery and u.search_tsv_tone @@ q.and_q then ts_rank_cd(u.search_tsv_tone, q.and_q)
              else ts_rank_cd(u.search_tsv_tone, q.or_q) * 0.5
            end as rank_score
          from retrieval_units u
          cross join q
          where u.workspace_id = $2
            and u.subject_id = $3
            and u.snapshot_id = $4
            and u.state = 'ACTIVE'
            and q.or_q is not null
            and u.search_tsv_tone @@ q.or_q
          order by rank_score desc, u.id
          limit $5
        )
        select hits.id, 'fts'::text, hits.rank_score::float8
        from hits
        where hits.workspace_id = $2
          and hits.subject_id = $3
          and hits.snapshot_id = $4
          and hits.state = 'ACTIVE'
          and hits.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
          and app.can_read_answer_unit(hits.workspace_id, hits.subject_id, hits.audience_id, hits.sensitivity)
        order by hits.rank_score desc, hits.id
        limit $6
      $tone$
      using p_query, p_workspace, p_subject, p_snapshot, v_over, v_limit;
    else
      return query execute $folded$
        with norm as (
          select app.search_norm($1) as q
        ),
        or_src as (
          select (
            select string_agg(lexeme, ' | ' order by ord)
            from (
              select tok as lexeme, min(ord) as ord
              from (
                select left(tok, 64) as tok, row_number() over () as ord
                from norm
                cross join lateral regexp_split_to_table(norm.q, '[^[:alnum:]]+') as tok
              ) split
              where char_length(tok) >= 2
              group by tok
              order by min(ord)
              limit 32
            ) terms
          ) as expr
        ),
        q as (
          select
            websearch_to_tsquery('simple', norm.q) as and_q,
            case when or_src.expr is null then null::tsquery else to_tsquery('simple', or_src.expr) end as or_q
          from norm, or_src
        ),
        hits as (
          select
            u.id, u.workspace_id, u.subject_id, u.snapshot_id, u.state, u.unit_kind, u.audience_id, u.sensitivity,
            case
              when q.and_q <> ''::tsquery and u.search_tsv @@ q.and_q then ts_rank_cd(u.search_tsv, q.and_q)
              else ts_rank_cd(u.search_tsv, q.or_q) * 0.5
            end as rank_score
          from retrieval_units u
          cross join q
          where u.workspace_id = $2
            and u.subject_id = $3
            and u.snapshot_id = $4
            and u.state = 'ACTIVE'
            and q.or_q is not null
            and u.search_tsv @@ q.or_q
          order by rank_score desc, u.id
          limit $5
        )
        select hits.id, 'fts'::text, hits.rank_score::float8
        from hits
        where hits.workspace_id = $2
          and hits.subject_id = $3
          and hits.snapshot_id = $4
          and hits.state = 'ACTIVE'
          and hits.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
          and app.can_read_answer_unit(hits.workspace_id, hits.subject_id, hits.audience_id, hits.sensitivity)
        order by hits.rank_score desc, hits.id
        limit $6
      $folded$
      using p_query, p_workspace, p_subject, p_snapshot, v_over, v_limit;
    end if;

    return query execute $trgm$
      with hits as (
        select
          u.id, u.workspace_id, u.subject_id, u.snapshot_id, u.state, u.unit_kind, u.audience_id, u.sensitivity,
          (app.search_norm($1) <<-> app.search_norm(u.text)) as dist
        from retrieval_units u
        where u.workspace_id = $2
          and u.subject_id = $3
          and u.snapshot_id = $4
          and u.state = 'ACTIVE'
          and app.search_norm(u.text) %> app.search_norm($1)
        order by dist, u.id
        limit $5
      )
      select hits.id, 'trigram'::text, hits.dist::float8
      from hits
      where hits.workspace_id = $2
        and hits.subject_id = $3
        and hits.snapshot_id = $4
        and hits.state = 'ACTIVE'
        and hits.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
        and app.can_read_answer_unit(hits.workspace_id, hits.subject_id, hits.audience_id, hits.sensitivity)
      order by hits.dist, hits.id
      limit $6
    $trgm$
    using p_query, p_workspace, p_subject, p_snapshot, v_over, v_limit;
  end if;

  if v_vector_ok then
    return query execute format($vec$
      select u.id, 'vector'::text, hits.dist::float8
      from (
        select
          e.unit_id as id,
          e.workspace_id,
          (e.embedding::halfvec(2048) <=> $1::halfvec(2048)) as dist
        from unit_embeddings e
        where e.embedding_model_id = %L
          and exists (
            select 1
            from retrieval_units s
            where s.id = e.unit_id
              and s.workspace_id = e.workspace_id
              and s.snapshot_id = $2
              and s.state = 'ACTIVE'
          )
        order by e.embedding::halfvec(2048) <=> $1::halfvec(2048)
        limit $3
      ) hits
      join retrieval_units u
        on u.id = hits.id
       and u.workspace_id = hits.workspace_id
      where u.workspace_id = $4
        and u.subject_id = $5
        and u.snapshot_id = $2
        and u.state = 'ACTIVE'
        and u.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
        and app.can_read_answer_unit(u.workspace_id, u.subject_id, u.audience_id, u.sensitivity)
      order by hits.dist, u.id
      limit $6
    $vec$, p_model)
    using p_vector, p_snapshot, v_over, p_workspace, p_subject, v_limit;
  end if;
end
$$;

revoke all on function app.retrieve_candidates(uuid, uuid, uuid, text, text, text, int) from public;
grant execute on function app.retrieve_candidates(uuid, uuid, uuid, text, text, text, int) to posthumous_app;
