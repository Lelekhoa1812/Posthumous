-- 0027: app-role writes on claim_edges and entity_aliases are steward-only.
-- 0018 already gates reads. Writes were still app.is_member, so a listener member could change them.
-- The subject is the claim's subject, or the alias's person. Worker policies from 0006 stay.
-- 0021, 0022, 0024, 0025 and 0026 are not edited. This file does not replace app.retrieve_candidates.

drop policy app_insert on claim_edges;
drop policy app_update on claim_edges;
drop policy app_delete on claim_edges;

drop policy app_insert on entity_aliases;
drop policy app_update on entity_aliases;
drop policy app_delete on entity_aliases;

create policy app_insert on claim_edges for insert to posthumous_app
  with check (
    exists (
      select 1 from claims c
      where c.id = claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
    and exists (
      select 1 from claims c
      where c.id = other_claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  );

create policy app_update on claim_edges for update to posthumous_app
  using (
    exists (
      select 1 from claims c
      where c.id = claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
    and exists (
      select 1 from claims c
      where c.id = other_claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  )
  with check (
    exists (
      select 1 from claims c
      where c.id = claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
    and exists (
      select 1 from claims c
      where c.id = other_claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  );

create policy app_delete on claim_edges for delete to posthumous_app
  using (
    exists (
      select 1 from claims c
      where c.id = claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
    and exists (
      select 1 from claims c
      where c.id = other_claim_id
        and c.workspace_id = claim_edges.workspace_id
        and app.has_role(claim_edges.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  );

create policy app_insert on entity_aliases for insert to posthumous_app
  with check (
    exists (
      select 1 from person_entities e
      where e.id = entity_id
        and e.workspace_id = entity_aliases.workspace_id
        and app.has_role(entity_aliases.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
  );

create policy app_update on entity_aliases for update to posthumous_app
  using (
    exists (
      select 1 from person_entities e
      where e.id = entity_id
        and e.workspace_id = entity_aliases.workspace_id
        and app.has_role(entity_aliases.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
  )
  with check (
    exists (
      select 1 from person_entities e
      where e.id = entity_id
        and e.workspace_id = entity_aliases.workspace_id
        and app.has_role(entity_aliases.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
  );

create policy app_delete on entity_aliases for delete to posthumous_app
  using (
    exists (
      select 1 from person_entities e
      where e.id = entity_id
        and e.workspace_id = entity_aliases.workspace_id
        and app.has_role(entity_aliases.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
  );

do $$
declare s uuid;
begin
  for s in select id from subjects order by id loop
    perform app.bump_policy_epoch(s, 'migration_0027');
  end loop;
end $$;
