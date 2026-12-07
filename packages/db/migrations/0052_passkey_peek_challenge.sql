-- 0052 lets the verifying service read an open passkey challenge without consuming it (follow-up to 0050/0051).
--
-- The app role cannot read webauthn_challenges. The service needs the challenge string to verify an assertion, but it
-- must not consume the challenge until the verified result is written. This returns the string only to the account the
-- challenge was issued to, only while it is open, for the same purpose and session. Consumption stays in
-- app.consume_webauthn_challenge / app.complete_passkey_step_up, in the same transaction as the write.

create or replace function app.peek_webauthn_challenge(
  p_id uuid,
  p_purpose text,
  p_session_fingerprint text default null
) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := app.current_account_id(); c webauthn_challenges%rowtype;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  select * into c from webauthn_challenges where id = p_id and account_id = me;
  if not found or c.consumed_at is not null or c.expires_at <= now() or c.purpose <> p_purpose then
    raise exception 'passkey challenge is not valid' using errcode = 'invalid_parameter_value';
  end if;
  if c.session_fingerprint is distinct from p_session_fingerprint then
    raise exception 'passkey session mismatch' using errcode = 'invalid_parameter_value';
  end if;
  return c.challenge;
end $$;

revoke execute on function app.peek_webauthn_challenge(uuid, text, text) from public;
grant execute on function app.peek_webauthn_challenge(uuid, text, text) to posthumous_app;
