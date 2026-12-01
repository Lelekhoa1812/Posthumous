-- 0019 tombstone through a steward function.
-- 0018 granted posthumous_app update(state) on retrieval_units, but its select policy shows only ACTIVE rows.
-- PostgreSQL checks the select policy against the new row when an update reads columns, so a steward
-- could never write TOMBSTONED. The column grant and update policy are removed. Stewards call
-- app.tombstone_answer_units instead. posthumous_worker keeps the 0006 update rights.

create or replace function app.tombstone_answer_units(ws uuid, subj uuid, cited uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  if ws is null or subj is null then
    raise exception 'tombstone needs a workspace and a subject' using errcode = '22004';
  end if;
  if not app.has_role(ws, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subj) then
    raise exception 'tombstone needs a steward role' using errcode = '42501';
  end if;
  update retrieval_units
  set state = 'TOMBSTONED'
  where workspace_id = ws
    and subject_id = subj
    and state = 'ACTIVE'
    and claim_ids && coalesce(cited, '{}'::uuid[]);
  get diagnostics n = row_count;
  return n;
end
$$;

revoke all on function app.tombstone_answer_units(uuid, uuid, uuid[]) from public;
grant execute on function app.tombstone_answer_units(uuid, uuid, uuid[]) to posthumous_app;

drop policy app_update on retrieval_units;
revoke update (state) on public.retrieval_units from posthumous_app;

do $$
declare s uuid;
begin
  for s in select id from subjects order by id loop
    perform app.bump_policy_epoch(s, 'migration_0019');
  end loop;
end $$;
