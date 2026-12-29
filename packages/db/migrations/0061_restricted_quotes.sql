-- 0061 a restricted claim hides its words wherever retrieval reloads segment text.
-- Listeners cannot select RESTRICTED claims, but can select the APPROVED segment that holds the sentence.
-- This returns only the quotes on segments the caller can already read in full, so retrieval can cut them.

create function app.restricted_quotes(ws uuid, subj uuid, segs uuid[])
returns table (segment_id uuid, quote text, quote_char_start int, quote_char_end int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.segment_id, e.quote, e.quote_char_start, e.quote_char_end
  from claim_evidence e
  join claims c on c.workspace_id = e.workspace_id and c.id = e.claim_id and c.review_state = 'RESTRICTED'
  join segments s on s.workspace_id = e.workspace_id and s.id = e.segment_id and s.subject_id = c.subject_id
  where e.workspace_id = ws
    and s.subject_id = subj
    and e.segment_id = any(coalesce(segs, '{}'::uuid[]))
    and e.role = 'supports'
    and (
      app.has_role(ws, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subj)
      or (s.review_state = 'APPROVED' and app.can_see(ws, subj, s.audience_id))
    )
$$;

revoke all on function app.restricted_quotes(uuid, uuid, uuid[]) from public;
grant execute on function app.restricted_quotes(uuid, uuid, uuid[]) to posthumous_app, posthumous_worker;
