-- 0018 answer-index scope (ADR 0011 §3 talk_only).
-- Listeners read retrieval_units and unit_embeddings only with a live memorial grant,
-- the unit audience, and a sensitivity below RESTRICTED. Stewards keep full reads.
-- Story tables stay on app.can_see, so a revoked memorial grant does not hide stories.
-- posthumous_worker keeps the 0006 worker_scope policies. Jobs still read every unit
-- in the job workspace and subject, including RESTRICTED and TOMBSTONED rows.

alter table retrieval_units
  add column sensitivity text not null default 'NORMAL';

alter table retrieval_units
  add constraint retrieval_units_sensitivity_check
  check (sensitivity in ('NORMAL', 'RESTRICTED', 'HIGH_RISK'));

alter table retrieval_units
  add column text_sha256 bytea;

alter table retrieval_units
  add constraint retrieval_units_text_sha256_len
  check (text_sha256 is null or octet_length(text_sha256) = 32);

-- authored_by_subject already exists (0004). Backfill it only where a source row decides it.
-- Old rows keep a null text_sha256 until the next compile.

update retrieval_units u
set sensitivity = sub.sensitivity
from (
  select u2.id,
    case
      when bool_or(c.sensitivity = 'HIGH_RISK') then 'HIGH_RISK'
      when bool_or(c.sensitivity = 'RESTRICTED') then 'RESTRICTED'
      else 'NORMAL'
    end as sensitivity
  from retrieval_units u2
  join claims c on c.subject_id = u2.subject_id
    and (
      c.id = any(u2.claim_ids)
      or exists (
        select 1 from claim_evidence e
        where e.claim_id = c.id
          and e.role = 'supports'
          and e.segment_id = any(u2.source_segment_ids)
      )
    )
  group by u2.id
) sub
where u.id = sub.id;

update retrieval_units u
set authored_by_subject = sub.ok
from (
  select u2.id,
    bool_and(c.assertion_kind = 'SUBJECT_DIRECT')
      and not exists (
        select 1
        from segments s
        left join lateral (
          select metadata_json
          from asset_versions v
          where v.asset_id = s.asset_id
          order by v.version desc
          limit 1
        ) v on true
        where s.id = any(u2.source_segment_ids)
          and (
            s.authored_by_subject = false
            or coalesce(v.metadata_json ->> 'authorship', '') = 'CONTRIBUTOR'
          )
      ) as ok
  from retrieval_units u2
  join claims c on c.id = any(u2.claim_ids)
  group by u2.id
) sub
where u.id = sub.id;

update retrieval_units u
set authored_by_subject = sub.ok
from (
  select u2.id,
    case
      when bool_or(coalesce(v.metadata_json ->> 'authorship', '') = 'CONTRIBUTOR') then false
      when bool_and(
        s.authored_by_subject
        and (
          coalesce(v.metadata_json ->> 'authorship', '') = 'SUBJECT'
          or (a.kind in ('AUDIO', 'VIDEO') and s.kind = 'UTTERANCE')
        )
      ) then true
      else null
    end as ok
  from retrieval_units u2
  join segments s on s.id = any(u2.source_segment_ids)
  join assets a on a.id = s.asset_id
  left join lateral (
    select metadata_json
    from asset_versions v
    where v.asset_id = a.id
    order by v.version desc
    limit 1
  ) v on true
  where cardinality(u2.claim_ids) = 0
  group by u2.id
) sub
where u.id = sub.id and sub.ok is not null;

create index retrieval_units_text_sha256 on retrieval_units (subject_id, text_sha256)
  where text_sha256 is not null;

-- Stewards read every sensitivity. Everyone else needs can_see, a live memorial grant
-- for this audience (or a grant with a null audience), and a normal sensitivity.
create or replace function app.can_read_answer_unit(ws uuid, subj uuid, aud uuid, sens text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select app.has_role(ws, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subj)
    or (
      app.can_see(ws, subj, aud)
      and sens is not null
      and sens not in ('RESTRICTED', 'HIGH_RISK')
      and exists (
        select 1 from grants g
        where g.workspace_id = ws
          and g.subject_id = subj
          and g.grantee_account_id = app.current_account_id()
          and g.action in ('MEMORIAL_TEXT', 'MEMORIAL_VOICE')
          and g.revoked_at is null
          and g.valid_from <= now()
          and (g.expires_at is null or g.expires_at > now())
          and (g.audience_id is null or g.audience_id = aud)
      )
    )
$$;

revoke all on function app.can_read_answer_unit(uuid, uuid, uuid, text) from public;
grant execute on function app.can_read_answer_unit(uuid, uuid, uuid, text) to posthumous_app, posthumous_worker;

drop policy app_select on retrieval_units;
create policy app_select on retrieval_units for select to posthumous_app using (
  state = 'ACTIVE'
  and app.can_read_answer_unit(workspace_id, subject_id, audience_id, sensitivity)
);

drop policy app_select on unit_embeddings;
create policy app_select on unit_embeddings for select to posthumous_app using (
  exists (
    select 1 from retrieval_units u
    where u.id = unit_embeddings.unit_id
      and u.state = 'ACTIVE'
      and app.can_read_answer_unit(u.workspace_id, u.subject_id, u.audience_id, u.sensitivity)
  )
);

-- Tombstone is a steward write of the state column only. Workers keep full table update from 0006.
revoke update on public.retrieval_units from posthumous_app;
grant update (state) on public.retrieval_units to posthumous_app;

create policy app_update on retrieval_units for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));

-- claim_edges: 0006 app_member was for all. Writes stay member-wide. Listeners see an edge only
-- when claims RLS shows both ends. Stewards of an endpoint subject still see the row.
drop policy app_member on claim_edges;
create policy app_select on claim_edges for select to posthumous_app using (
  exists (
    select 1 from claims c
    where c.id = claim_edges.claim_id
      and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
  )
  or (
    exists (
      select 1 from claims c
      where c.id = claim_edges.claim_id and c.workspace_id = claim_edges.workspace_id
    )
    and exists (
      select 1 from claims c
      where c.id = claim_edges.other_claim_id and c.workspace_id = claim_edges.workspace_id
    )
  )
);
create policy app_insert on claim_edges for insert to posthumous_app
  with check (app.is_member(workspace_id));
create policy app_update on claim_edges for update to posthumous_app
  using (app.is_member(workspace_id))
  with check (app.is_member(workspace_id));
create policy app_delete on claim_edges for delete to posthumous_app
  using (app.is_member(workspace_id));

-- entity_aliases: visible only when person_entities RLS shows the parent. Writes stay member-wide.
drop policy app_member on entity_aliases;
create policy app_select on entity_aliases for select to posthumous_app using (
  exists (
    select 1 from person_entities e
    where e.id = entity_aliases.entity_id
      and e.workspace_id = entity_aliases.workspace_id
  )
);
create policy app_insert on entity_aliases for insert to posthumous_app
  with check (app.is_member(workspace_id));
create policy app_update on entity_aliases for update to posthumous_app
  using (app.is_member(workspace_id))
  with check (app.is_member(workspace_id));
create policy app_delete on entity_aliases for delete to posthumous_app
  using (app.is_member(workspace_id));

-- audiences: can_see is security definer. A direct read of audience_members would recurse,
-- because that table's select policy reads audiences. Stewards pass can_see for every audience.
-- A listener passes it only for a live audience_members row, and only while workspace membership is live.
drop policy app_select on audiences;
create policy app_select on audiences for select to posthumous_app using (
  app.can_see(workspace_id, subject_id, id)
);

do $$
declare s uuid;
begin
  for s in select id from subjects order by id loop
    perform app.bump_policy_epoch(s, 'migration_0018');
  end loop;
end $$;
