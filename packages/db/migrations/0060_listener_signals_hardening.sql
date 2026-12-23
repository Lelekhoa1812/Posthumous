-- Review of 0059 before release: the database, not the client, decides what may be shared with the keeper.
-- A rating shares only from a session that showed the notice and never for a safety or neutral reply, and only the
-- person themselves or, after death, the owner reads the list. Signatures are unchanged.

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
    values (s.workspace_id, s.id, t.id, me, p_rating, p_reason,
      -- Shared only if this session showed the notice, and never a safety or neutral reply.
      coalesce(p_share, false) and p_rating = 'NOT_RIGHT' and s.keeper_notice and t.response_class in ('ANSWER', 'PARTIAL', 'ABSTAIN'))
  on conflict (turn_id, viewer_id) do update
    set rating = excluded.rating, reason = excluded.reason, shared_with_keeper = excluded.shared_with_keeper, updated_at = now();
  return true;
end $$;

create or replace function app.keeper_listener_signals(p_subject_id uuid)
returns table (kind text, at timestamptz, question text, output jsonb, reason text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare ws uuid; gone boolean;
begin
  select s.workspace_id, s.deceased_attested_at is not null into ws, gone from subjects s where s.id = p_subject_id;
  -- The same rule as who manages a memorial: the person themselves, or its owner once the person has died.
  if ws is null or not (app.has_role(ws, array['SUBJECT'], p_subject_id) or (gone and app.has_role(ws, array['OWNER'], p_subject_id))) then
    return;
  end if;
  return query
    (select 'NOT_RIGHT'::text, f.updated_at, t.input_text, t.output_envelope, f.reason
       from turn_feedback f
       join turns t on t.id = f.turn_id
       join sessions s on s.id = t.session_id
      where s.workspace_id = ws and s.subject_id = p_subject_id and f.shared_with_keeper and f.rating = 'NOT_RIGHT'
        and t.response_class in ('ANSWER', 'PARTIAL', 'ABSTAIN')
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
