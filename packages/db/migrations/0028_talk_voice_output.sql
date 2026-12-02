-- B06d: voice output for verified talk lines (ADR 0007 §5, ADR 0011 §1-2).

-- The speech plan of a committed turn: the screen lines and the only server strings that may be spoken.
-- Written once, right after the turn commits. Null on turns from before this migration (all text-only).
alter table turns add column speech jsonb;

-- A listener reads and writes only their own speech usage, so the per-viewer daily minute cap runs in the request path.
create policy app_own_select on speech_usage for select to posthumous_app
  using (account_id = app.current_account_id());
create policy app_own_insert on speech_usage for insert to posthumous_app
  with check (account_id = app.current_account_id() and workspace_id is not null);
