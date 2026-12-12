-- 0055 archive consent for memorials opened before it was recorded.
--
-- Opening a posthumous memorial recorded posthumous_text (and voice) consent from the owner's terms confirmation, but
-- not archive consent, which adding and reviewing stories needs. Every such memorial showed "Stories are not open yet"
-- to the owner who had just opened it. openPosthumousMemorial now records archive consent in the same transaction;
-- this backfills it, from the same confirmation (same actor, terms version and basis), for memorials that have active
-- owner_for_deceased posthumous_text consent and no archive consent row at all. A revoked or rejected archive consent
-- is never touched. The consent fold trigger bumps policy_epoch for each event (Invariant 3). Forward-only.

do $$
declare r record; d text;
begin
  for r in
    select cs.workspace_id, cs.subject_id, ce.actor_account_id, ce.policy_version, cs.scope_json
      from consent_state cs
      join consent_events ce on ce.id = cs.event_id
     where cs.purpose = 'posthumous_text'
       and cs.state = 'ACTIVE'
       and cs.scope_json ->> 'basis' = 'owner_for_deceased'
       and not exists (select 1 from consent_state a where a.subject_id = cs.subject_id and a.purpose = 'archive')
  loop
    foreach d in array array['PENDING', 'VERIFIED', 'ACTIVE'] loop
      insert into consent_events (workspace_id, subject_id, version, purpose, decision, scope_json, policy_version, actor_account_id)
      values (r.workspace_id, r.subject_id, 1, 'archive', d,
              jsonb_build_object('terms_version', r.scope_json ->> 'terms_version', 'basis', 'owner_for_deceased', 'backfill', '0055'),
              r.policy_version, r.actor_account_id);
    end loop;
  end loop;
end $$;
