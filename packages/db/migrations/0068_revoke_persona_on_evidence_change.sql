-- 0068 an approved persona takes effect at publish from this release on, so it must stop the moment the words it
-- learned from may no longer be used. Its style holds phrases copied from those passages. The rule lives here, not
-- in each code path that restricts a claim or edits a passage.
--
-- Forward-only and idempotent. The statements that restrict or withdraw already bump policy_epoch.

create or replace function app.revoke_personas_using(ws uuid, segment uuid) returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update persona_versions
     set state = 'REVOKED'
   where workspace_id = ws
     and state in ('DRAFT', 'APPROVED', 'RETIRED')
     and evidence_manifest @> jsonb_build_array(jsonb_build_object('segmentId', segment::text))
$$;

create or replace function app.persona_on_claim_restricted() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform app.revoke_personas_using(e.workspace_id, e.segment_id)
     from claim_evidence e
    where e.workspace_id = new.workspace_id and e.claim_id = new.id;
  return null;
end $$;

create or replace function app.persona_on_evidence_added() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from claims c where c.workspace_id = new.workspace_id and c.id = new.claim_id and c.review_state = 'RESTRICTED') then
    perform app.revoke_personas_using(new.workspace_id, new.segment_id);
  end if;
  return null;
end $$;

create or replace function app.persona_on_segment_changed() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform app.revoke_personas_using(new.workspace_id, new.id);
  return null;
end $$;

revoke all on function app.revoke_personas_using(uuid, uuid) from public;

drop trigger if exists persona_claim_restricted on public.claims;
create trigger persona_claim_restricted
  after update of review_state on public.claims
  for each row
  when (new.review_state = 'RESTRICTED' and old.review_state is distinct from new.review_state)
  execute function app.persona_on_claim_restricted();

drop trigger if exists persona_evidence_added on public.claim_evidence;
create trigger persona_evidence_added
  after insert on public.claim_evidence
  for each row
  execute function app.persona_on_evidence_added();

-- Only a change that takes a passage away from the persona: approving a passage revokes nothing.
drop trigger if exists persona_segment_changed on public.segments;
create trigger persona_segment_changed
  after update of review_state, authored_by_subject, attribution_state, audience_id, native_text on public.segments
  for each row
  when (
    (old.review_state = 'APPROVED' and new.review_state is distinct from old.review_state)
    or new.authored_by_subject is distinct from old.authored_by_subject
    or new.attribution_state is distinct from old.attribution_state
    or new.audience_id is distinct from old.audience_id
    or new.native_text is distinct from old.native_text
  )
  execute function app.persona_on_segment_changed();

-- Anything already built from restricted words.
select app.revoke_personas_using(e.workspace_id, e.segment_id)
  from public.claim_evidence e
  join public.claims c on c.workspace_id = e.workspace_id and c.id = e.claim_id
 where c.review_state = 'RESTRICTED';

-- An approved style holds the person's phrases, so it now reaches only this memorial's members, and a group style only
-- that group. Before this, any member of the workspace could read every approved version.
drop policy if exists app_select on public.persona_versions;
create policy app_select on public.persona_versions for select to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
    or (
      state = 'APPROVED'
      and app.has_role(workspace_id, array['CONTRIBUTOR', 'VIEWER'], subject_id)
      and (relationship_scope is null or app.can_see(workspace_id, subject_id, relationship_scope))
    )
  );
