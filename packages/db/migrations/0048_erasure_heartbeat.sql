-- 0048 erasure heartbeat (Wave 18, review R4).
--
-- A RUNNING erasure request is reclaimed after 20 minutes without progress (0046). A slow but live storage stage could
-- therefore be reclaimed and run twice. The worker now refreshes updated_at while it makes progress.
-- Only a RUNNING request in the worker's own workspace can be touched, and the touch never changes state.
--
-- Forward-only and idempotent (CREATE OR REPLACE / GRANT are safe to repeat).

create or replace function app.touch_erasure_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job_ws uuid := app.job_workspace_id();
  v_zero_ws constant uuid := '00000000-0000-0000-0000-000000000000'::uuid;
  v_rows int;
begin
  if v_job_ws is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;

  update public.erasure_requests er
  set updated_at = now()
  where er.id = p_request_id
    and er.state = 'RUNNING'
    and (v_job_ws = v_zero_ws or er.workspace_id = v_job_ws);
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end $$;

revoke all on function app.touch_erasure_request(uuid) from public, posthumous_app;
grant execute on function app.touch_erasure_request(uuid) to posthumous_worker;
