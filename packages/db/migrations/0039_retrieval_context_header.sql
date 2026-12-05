-- 0039 contextual retrieval headers and English-stemmed full-text search.
-- Applied migrations (0003, 0004, 0021, 0024, 0025, 0026) are not edited.
-- Adds nullable context_header on segments and retrieval_units so interviewer prompts,
-- guided-capture prompts and document titles are searchable without altering verbatim
-- retrieval_units.text or segments.native_text (preserving byte offsets and invariant 4).
-- Policies are unchanged, so this migration does not bump policy_epoch.

alter table segments
  add column context_header text;

alter table retrieval_units
  add column context_header text;

-- Rebuild generated tsvector columns so context_header is indexed alongside verbatim text.
-- Dropping search_tsv and search_tsv_tone removes their dependent GIN indexes cleanly.
alter table retrieval_units
  drop column search_tsv,
  drop column search_tsv_tone;

alter table retrieval_units
  add column search_tsv tsvector
    generated always as (
      to_tsvector('simple', app.search_norm(coalesce(context_header || E'\n', '') || text))
    ) stored,
  add column search_tsv_tone tsvector
    generated always as (
      to_tsvector('simple', coalesce(context_header || E'\n', '') || text)
    ) stored,
  add column search_tsv_en tsvector
    generated always as (
      to_tsvector('english', app.search_norm(coalesce(context_header || E'\n', '') || text))
    ) stored;

create index retrieval_units_tsv on retrieval_units using gin (search_tsv);
create index retrieval_units_tsv_tone on retrieval_units using gin (search_tsv_tone);
create index retrieval_units_tsv_en_idx on retrieval_units using gin (search_tsv_en);

-- Same signature, same 0018 authorisation predicate and same GUC save/restore as 0026.
-- Non-toned queries now match against English-stemmed search_tsv_en alongside search_tsv ('simple'),
-- while toned Vietnamese queries continue using search_tsv_tone ('simple') unchanged.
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
  v_steward boolean;
  v_audiences uuid[];
  v_embedded int;
  v_iter text;
  v_ef text;
  v_max text;
  v_trgm text;
  v_seq text;
begin
  -- search_path is public, pg_temp. Both objects live in public.
  perform '[0]'::vector;
  perform similarity('a', 'a');
  v_iter := current_setting('hnsw.iterative_scan', true);
  v_ef := current_setting('hnsw.ef_search', true);
  v_max := current_setting('hnsw.max_scan_tuples', true);
  v_trgm := current_setting('pg_trgm.word_similarity_threshold', true);
  v_seq := current_setting('enable_seqscan', true);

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

  v_steward := coalesce(app.has_role(p_workspace, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], p_subject), false);
  select coalesce(array_agg(a.id), '{}'::uuid[])
    into v_audiences
  from audiences a
  where a.workspace_id = p_workspace
    and a.subject_id = p_subject
    and not v_steward
    and app.can_see(p_workspace, p_subject, a.id)
    and exists (
      select 1
      from grants g
      where g.workspace_id = p_workspace
        and g.subject_id = p_subject
        and g.grantee_account_id = app.current_account_id()
        and g.action in ('MEMORIAL_TEXT', 'MEMORIAL_VOICE')
        and g.revoked_at is null
        and g.valid_from <= now()
        and (g.expires_at is null or g.expires_at > now())
        and (g.audience_id is null or g.audience_id = a.id)
    );
  v_audiences := coalesce(v_audiences, '{}'::uuid[]);

  perform set_config('hnsw.ef_search', '100', true);
  perform set_config('hnsw.max_scan_tuples', '20000', true);
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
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
          and (
            $7::boolean
            or (
              hits.audience_id is not null
              and hits.sensitivity is not null
              and hits.sensitivity not in ('RESTRICTED', 'HIGH_RISK')
              and hits.audience_id = any($8::uuid[])
            )
          )
        order by hits.rank_score desc, hits.id
        limit $6
      $tone$
      using p_query, p_workspace, p_subject, p_snapshot, v_over, v_limit, v_steward, v_audiences;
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
            case when or_src.expr is null then null::tsquery else to_tsquery('simple', or_src.expr) end as or_q,
            websearch_to_tsquery('english', norm.q) as and_q_en,
            case when or_src.expr is null then null::tsquery else to_tsquery('english', or_src.expr) end as or_q_en
          from norm, or_src
        ),
        hits_simple as (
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
            and q.or_q <> ''::tsquery
            and u.search_tsv @@ q.or_q
          order by rank_score desc, u.id
          limit $5
        ),
        hits_en as (
          select
            u.id, u.workspace_id, u.subject_id, u.snapshot_id, u.state, u.unit_kind, u.audience_id, u.sensitivity,
            case
              when q.and_q_en <> ''::tsquery and u.search_tsv_en @@ q.and_q_en then ts_rank_cd(u.search_tsv_en, q.and_q_en)
              else ts_rank_cd(u.search_tsv_en, q.or_q_en) * 0.5
            end as rank_score
          from retrieval_units u
          cross join q
          where u.workspace_id = $2
            and u.subject_id = $3
            and u.snapshot_id = $4
            and u.state = 'ACTIVE'
            and q.or_q_en is not null
            and q.or_q_en <> ''::tsquery
            and u.search_tsv_en @@ q.or_q_en
          order by rank_score desc, u.id
          limit $5
        ),
        hits as (
          select
            combined.id,
            combined.workspace_id,
            combined.subject_id,
            combined.snapshot_id,
            combined.state,
            combined.unit_kind,
            combined.audience_id,
            combined.sensitivity,
            max(combined.rank_score) as rank_score
          from (
            select * from hits_simple
            union all
            select * from hits_en
          ) combined
          group by
            combined.id,
            combined.workspace_id,
            combined.subject_id,
            combined.snapshot_id,
            combined.state,
            combined.unit_kind,
            combined.audience_id,
            combined.sensitivity
          order by max(combined.rank_score) desc, combined.id
          limit $5
        )
        select hits.id, 'fts'::text, hits.rank_score::float8
        from hits
        where hits.workspace_id = $2
          and hits.subject_id = $3
          and hits.snapshot_id = $4
          and hits.state = 'ACTIVE'
          and hits.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
          and (
            $7::boolean
            or (
              hits.audience_id is not null
              and hits.sensitivity is not null
              and hits.sensitivity not in ('RESTRICTED', 'HIGH_RISK')
              and hits.audience_id = any($8::uuid[])
            )
          )
        order by hits.rank_score desc, hits.id
        limit $6
      $folded$
      using p_query, p_workspace, p_subject, p_snapshot, v_over, v_limit, v_steward, v_audiences;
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
        and (
            $7::boolean
            or (
              hits.audience_id is not null
              and hits.sensitivity is not null
              and hits.sensitivity not in ('RESTRICTED', 'HIGH_RISK')
              and hits.audience_id = any($8::uuid[])
            )
          )
      order by hits.dist, hits.id
      limit $6
    $trgm$
    using p_query, p_workspace, p_subject, p_snapshot, v_over, v_limit, v_steward, v_audiences;
  end if;

  if v_vector_ok then
    -- Snapshot size, not the caller's visible subset. The HNSW filter is the snapshot.
    select count(*)::int
      into v_embedded
    from retrieval_units u
    where u.workspace_id = p_workspace
      and u.subject_id = p_subject
      and u.snapshot_id = p_snapshot
      and u.state = 'ACTIVE'
      and u.unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
      and exists (
        select 1
        from unit_embeddings e
        where e.unit_id = u.id
          and e.embedding_model_id = p_model
      );
    v_embedded := coalesce(v_embedded, 0);

    if v_embedded <= 2000 then
      -- Exact distance stays off the global HNSW graph. relaxed_order is restored before exit.
      perform set_config('hnsw.iterative_scan', 'off', true);
      return query
      select picked.id, 'vector'::text, picked.dist
      from (
        select u.id,
          (e.embedding::halfvec(2048) <=> p_vector::halfvec(2048))::float8 as dist
        from (
          select id, workspace_id
          from retrieval_units
          where workspace_id = p_workspace
            and subject_id = p_subject
            and snapshot_id = p_snapshot
            and state = 'ACTIVE'
            and unit_kind in ('SEGMENT_WINDOW', 'CLAIM', 'CAPTURE_ANSWER')
            and (
              v_steward
              or (
                audience_id is not null
                and sensitivity is not null
                and sensitivity not in ('RESTRICTED', 'HIGH_RISK')
                and audience_id = any(v_audiences)
              )
            )
          offset 0
        ) u
        join unit_embeddings e
          on e.unit_id = u.id
         and e.embedding_model_id = p_model
      ) picked
      order by picked.dist, picked.id
      limit v_limit;
    else
      -- Sequential scans are off only while this index scan runs. The caller's value is restored.
      perform set_config('enable_seqscan', 'off', true);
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
          and (
            $7::boolean
            or (
              u.audience_id is not null
              and u.sensitivity is not null
              and u.sensitivity not in ('RESTRICTED', 'HIGH_RISK')
              and u.audience_id = any($8::uuid[])
            )
          )
        order by hits.dist, u.id
        limit $6
      $vec$, p_model)
      using p_vector, p_snapshot, v_over, p_workspace, p_subject, v_limit, v_steward, v_audiences;
    end if;
  end if;

  if v_iter is not null and v_iter <> '' then
    perform set_config('hnsw.iterative_scan', v_iter, true);
  end if;
  if v_ef is not null and v_ef <> '' then
    perform set_config('hnsw.ef_search', v_ef, true);
  end if;
  if v_max is not null and v_max <> '' then
    perform set_config('hnsw.max_scan_tuples', v_max, true);
  end if;
  if v_trgm is not null and v_trgm <> '' then
    perform set_config('pg_trgm.word_similarity_threshold', v_trgm, true);
  end if;
  if v_seq is not null and v_seq <> '' then
    perform set_config('enable_seqscan', v_seq, true);
  end if;
exception
  when others then
    if v_iter is not null and v_iter <> '' then
      perform set_config('hnsw.iterative_scan', v_iter, true);
    end if;
    if v_ef is not null and v_ef <> '' then
      perform set_config('hnsw.ef_search', v_ef, true);
    end if;
    if v_max is not null and v_max <> '' then
      perform set_config('hnsw.max_scan_tuples', v_max, true);
    end if;
    if v_trgm is not null and v_trgm <> '' then
      perform set_config('pg_trgm.word_similarity_threshold', v_trgm, true);
    end if;
    if v_seq is not null and v_seq <> '' then
      perform set_config('enable_seqscan', v_seq, true);
    end if;
    raise;
end
$$;

revoke all on function app.retrieve_candidates(uuid, uuid, uuid, text, text, text, int) from public;
grant execute on function app.retrieve_candidates(uuid, uuid, uuid, text, text, text, int) to posthumous_app;
