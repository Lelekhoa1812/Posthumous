-- 0054 per-answer feedback from the person listening ("this helped" / "this isn't right").
--
-- Content-free by design (Invariant 7): a rating and one reason from a closed list, never free text, never the
-- question or the answer. The turn already holds its content under retention policy; feedback only points at it.
-- A viewer can rate only a committed turn of their own session. One row per (turn, viewer); a second rating replaces
-- the first. Writes go through a security-definer function; the app role reads its own rows only.
-- Not a security-relevant change, so no policy_epoch bump (Invariant 3). Forward-only and idempotent.

create table if not exists turn_feedback (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null,
  session_id uuid not null,
  turn_id uuid not null references turns(id),
  viewer_id uuid not null references accounts(id),
  rating text not null check (rating in ('HELPFUL', 'NOT_RIGHT')),
  reason text check (reason in ('WRONG_FACT', 'NOT_WHAT_I_ASKED', 'UPSETTING', 'OTHER')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (turn_id, viewer_id),
  foreign key (workspace_id, session_id) references sessions(workspace_id, id),
  check ((rating = 'NOT_RIGHT') or reason is null)
);
create index if not exists turn_feedback_session on turn_feedback (session_id);
create index if not exists turn_feedback_workspace_rating on turn_feedback (workspace_id, rating, created_at desc);

alter table turn_feedback enable row level security;
revoke all on turn_feedback from public, posthumous_app;
grant select on turn_feedback to posthumous_app;

drop policy if exists app_select on turn_feedback;
create policy app_select on turn_feedback for select to posthumous_app
  using (viewer_id = app.current_account_id());

-- Records or replaces the verified account's rating of one committed turn in its own session.
-- Returns false when the session is not theirs or the turn is not committed (the caller answers 404).
create or replace function app.record_turn_feedback(
  p_session_id uuid,
  p_request_id text,
  p_rating text,
  p_reason text default null
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); s sessions%rowtype; t turns%rowtype;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_rating not in ('HELPFUL', 'NOT_RIGHT') then
    raise exception 'unknown feedback rating' using errcode = 'invalid_parameter_value';
  end if;
  if p_reason is not null and (p_rating <> 'NOT_RIGHT' or p_reason not in ('WRONG_FACT', 'NOT_WHAT_I_ASKED', 'UPSETTING', 'OTHER')) then
    raise exception 'unknown feedback reason' using errcode = 'invalid_parameter_value';
  end if;
  select * into s from sessions where id = p_session_id and viewer_id = me;
  if not found then return false; end if;
  select * into t from turns where session_id = s.id and request_id = p_request_id and state = 'COMMITTED';
  if not found then return false; end if;
  insert into turn_feedback (workspace_id, session_id, turn_id, viewer_id, rating, reason)
    values (s.workspace_id, s.id, t.id, me, p_rating, p_reason)
  on conflict (turn_id, viewer_id) do update
    set rating = excluded.rating, reason = excluded.reason, updated_at = now();
  return true;
end $$;
revoke execute on function app.record_turn_feedback(uuid, text, text, text) from public;
grant execute on function app.record_turn_feedback(uuid, text, text, text) to posthumous_app;
