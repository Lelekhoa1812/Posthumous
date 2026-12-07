-- 0051 returns the challenge id from app.issue_webauthn_challenge (follow-up to 0050, forward-only).
--
-- The app role cannot read webauthn_challenges (no SELECT policy), so the client needs the id from the issuing call to
-- send back with the ceremony response. Behaviour is otherwise unchanged: 30 issues per 15 minutes per account, and no
-- row (not a null expiry) when rate limited.

drop function if exists app.issue_webauthn_challenge(text, text, text);

create or replace function app.issue_webauthn_challenge(
  p_purpose text,
  p_challenge text,
  p_session_fingerprint text default null
) returns table (challenge_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); recent int;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  if p_purpose not in ('REGISTER', 'ASSERT') then
    raise exception 'unknown passkey purpose' using errcode = 'invalid_parameter_value';
  end if;
  if p_challenge is null or char_length(p_challenge) < 16 or char_length(p_challenge) > 200 then
    raise exception 'invalid passkey challenge' using errcode = 'invalid_parameter_value';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('webauthn:' || me::text, 0));
  select count(*) into recent from webauthn_challenges
    where account_id = me and created_at > now() - interval '15 minutes';
  if recent >= 30 then return; end if;
  return query
    insert into webauthn_challenges (account_id, purpose, challenge, session_fingerprint, expires_at)
      values (me, p_purpose, p_challenge, p_session_fingerprint, now() + interval '5 minutes')
      returning id, webauthn_challenges.expires_at;
end $$;

revoke execute on function app.issue_webauthn_challenge(text, text, text) from public;
grant execute on function app.issue_webauthn_challenge(text, text, text) to posthumous_app;
