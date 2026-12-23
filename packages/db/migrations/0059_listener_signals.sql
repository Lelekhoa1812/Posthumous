-- Keeper review of flagged and unanswered questions, and opt-in memory across visits. Owner decisions 2026-12-23.
--
-- No new tables: everything lives on sessions, turns and turn_feedback, so erasure (0046, 0058) already removes it.
-- A listener's words reach the keeper only when the listener was told they would: the old code never sets these
-- columns, so earlier conversations and ratings stay private.

alter table sessions add column if not exists keeper_notice boolean not null default false;
alter table sessions add column if not exists remember boolean not null default false;
alter table turns add column if not exists shown_to_keeper boolean not null default false;
alter table turn_feedback add column if not exists shared_with_keeper boolean not null default false;

create index if not exists turns_shown_to_keeper on turns (session_id) where shown_to_keeper;

-- A fifth parameter with a default: the previous code's four-argument call still resolves, and shares nothing.
drop function if exists app.record_turn_feedback(uuid, text, text, text);
create or replace function app.record_turn_feedback(
  p_session_id uuid,
  p_request_id text,
  p_rating text,
  p_reason text default null,
  p_share boolean default false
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
  insert into turn_feedback (workspace_id, session_id, turn_id, viewer_id, rating, reason, shared_with_keeper)
    values (s.workspace_id, s.id, t.id, me, p_rating, p_reason, coalesce(p_share, false) and p_rating = 'NOT_RIGHT')
  on conflict (turn_id, viewer_id) do update
    set rating = excluded.rating, reason = excluded.reason, shared_with_keeper = excluded.shared_with_keeper, updated_at = now();
  return true;
end $$;
revoke all on function app.record_turn_feedback(uuid, text, text, text, boolean) from public;
grant execute on function app.record_turn_feedback(uuid, text, text, text, boolean) to posthumous_app;

-- What listeners chose or were told the keeper may read, for one memorial. Returns no rows for anyone who does not
-- keep it. Question and answer only; never who asked.
create or replace function app.keeper_listener_signals(p_subject_id uuid)
returns table (kind text, at timestamptz, question text, output jsonb, reason text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare ws uuid;
begin
  select s.workspace_id into ws from subjects s where s.id = p_subject_id;
  if ws is null or not app.has_role(ws, array['OWNER', 'SUBJECT'], p_subject_id) then return; end if;
  return query
    (select 'NOT_RIGHT'::text, f.updated_at, t.input_text, t.output_envelope, f.reason
       from turn_feedback f
       join turns t on t.id = f.turn_id
       join sessions s on s.id = t.session_id
      where s.workspace_id = ws and s.subject_id = p_subject_id and f.shared_with_keeper and f.rating = 'NOT_RIGHT'
        and t.input_text is not null
      order by f.updated_at desc limit 20)
    union all
    (select 'UNANSWERED'::text, t.committed_at, t.input_text, null::jsonb, null::text
       from turns t
       join sessions s on s.id = t.session_id
      where s.workspace_id = ws and s.subject_id = p_subject_id and t.shown_to_keeper and t.state = 'COMMITTED'
        and t.input_text is not null and t.committed_at > now() - interval '60 days'
      order by t.committed_at desc limit 20);
end $$;
revoke all on function app.keeper_listener_signals(uuid) from public;
grant execute on function app.keeper_listener_signals(uuid) to posthumous_app;
