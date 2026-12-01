-- 0020 restrict hides the story text as well as the claim.
-- 0019 tombstoned only units that list the claim. A segment window that holds the same sentence has empty
-- claim_ids, so a listener could still read a restricted claim through it. With with_windows, units built
-- from a segment that supports a cited claim are tombstoned too. The next snapshot marks those windows RESTRICTED.

drop function app.tombstone_answer_units(uuid, uuid, uuid[]);

create function app.tombstone_answer_units(ws uuid, subj uuid, cited uuid[], with_windows boolean)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  ids uuid[] := coalesce(cited, '{}'::uuid[]);
  segs uuid[] := '{}'::uuid[];
  n integer;
begin
  if ws is null or subj is null or with_windows is null then
    raise exception 'tombstone needs a workspace, a subject and a window choice' using errcode = '22004';
  end if;
  if not app.has_role(ws, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subj) then
    raise exception 'tombstone needs a steward role' using errcode = '42501';
  end if;
  if with_windows then
    select coalesce(array_agg(distinct e.segment_id), '{}'::uuid[]) into segs
    from claim_evidence e
    join claims c on c.workspace_id = e.workspace_id and c.id = e.claim_id
    where e.workspace_id = ws
      and c.subject_id = subj
      and e.claim_id = any(ids)
      and e.role = 'supports';
  end if;
  update retrieval_units
  set state = 'TOMBSTONED'
  where workspace_id = ws
    and subject_id = subj
    and state = 'ACTIVE'
    and (claim_ids && ids or source_segment_ids && segs);
  get diagnostics n = row_count;
  return n;
end
$$;

revoke all on function app.tombstone_answer_units(uuid, uuid, uuid[], boolean) from public;
grant execute on function app.tombstone_answer_units(uuid, uuid, uuid[], boolean) to posthumous_app;
