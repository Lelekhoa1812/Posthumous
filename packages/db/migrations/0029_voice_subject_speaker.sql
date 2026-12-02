-- Keeper choice of which diarized speaker in a voice sample is the person being memorialised.
-- A sample with two real speakers and no choice stays out of the clone (voice cut, critique V3-2).
alter table voice_samples add column subject_speaker text check (subject_speaker is null or subject_speaker ~ '^[A-Za-z0-9_ .-]{1,64}$');

-- Security-relevant: changing this choice changes which voice is cloned. Bump every subject's epoch.
do $$
declare s uuid;
begin
  for s in select id from subjects order by id loop
    perform app.bump_policy_epoch(s, 'migration_0029');
  end loop;
end $$;
