-- B06d: voice output for verified talk lines (ADR 0007 §5, ADR 0011 §1-2).

-- The speech plan of a committed turn: the screen lines and the only server strings that may be spoken.
-- Written once, right after the turn commits. Null on turns from before this migration (all text-only).
alter table turns add column speech jsonb;

-- A listener reads only their own speech usage, so the per-viewer daily minute cap runs in the request path.
-- Inserts stay under 0012 app_insert (own account and an active workspace membership; accepted listeners hold one).
create policy app_own_select on speech_usage for select to posthumous_app
  using (account_id = app.current_account_id());

-- Security-relevant: a new read path on the usage ledger.
do $$
declare s uuid;
begin
  for s in select id from subjects order by id loop
    perform app.bump_policy_epoch(s, 'migration_0028');
  end loop;
end $$;
