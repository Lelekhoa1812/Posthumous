-- 0062 a recording still says the restricted words, so playback needs to know where they are.
-- Returns only segment times. It is not filtered by what the caller can see: a whole-file playback
-- also carries segments the listener cannot read.

create function app.restricted_audio(ws uuid, subj uuid, asset uuid)
returns table (start_ms bigint, end_ms bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.start_ms::bigint, s.end_ms::bigint
  from segments s
  where s.workspace_id = ws
    and s.subject_id = subj
    and s.asset_id = asset
    and app.is_member(ws)
    and (
      s.review_state = 'RESTRICTED'
      or exists (
        select 1
        from claim_evidence e
        join claims c on c.workspace_id = e.workspace_id and c.id = e.claim_id and c.subject_id = s.subject_id
        where e.workspace_id = s.workspace_id
          and e.segment_id = s.id
          and e.role = 'supports'
          and c.review_state = 'RESTRICTED'
      )
    )
$$;

revoke all on function app.restricted_audio(uuid, uuid, uuid) from public;
grant execute on function app.restricted_audio(uuid, uuid, uuid) to posthumous_app, posthumous_worker;
