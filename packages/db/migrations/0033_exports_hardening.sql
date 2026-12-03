-- 0033 exports hardening (review of B08 export half). Applied after 0032, which is never edited.
--
-- - policy_epoch: the subject's epoch when the build claimed the export. A READY archive whose subject has a later
--   epoch (any security-relevant change since the build) is refused at download with export_stale.
-- - requested_policy_epoch: the subject's epoch when the requester asked. The claim refuses to build if authority has
--   changed since, because the requester's executor or subject authority was decided at that epoch.
-- - build_started_at: set once, at the first claim. The archive's generatedAt is derived from it, so a retry writes the
--   same bytes instead of new ones.
-- - manifest_sha256: written by the build, but 0032 never created the column.
-- - fail_own_export: the request path may mark only its own REQUESTED export FAILED. The worker role keeps the generic
--   job path; the app role never gets update on exports.

alter table exports
  add column if not exists policy_epoch bigint,
  add column if not exists requested_policy_epoch bigint,
  add column if not exists build_started_at timestamptz,
  add column if not exists manifest_sha256 text check (manifest_sha256 is null or manifest_sha256 ~ '^[a-f0-9]{64}$');

-- Defensive: a FAILED row must carry a code before the constraint from 0032 is relied on. No rows match today.
update exports set failure_code = 'build_failed' where state = 'FAILED' and failure_code is null;

-- A request made before this migration has no recorded epoch, so its authority cannot be re-checked. Fail it now;
-- the requester starts again. (B08 export is not yet released, so this touches only test-branch rows.)
update exports
  set state = 'FAILED', failure_code = 'build_failed', finished_at = coalesce(finished_at, now())
  where state in ('REQUESTED', 'BUILDING') and requested_policy_epoch is null;

-- A READY archive must name the epoch it was built under, so the download recheck always has a value to compare.
alter table exports add constraint exports_ready_has_epoch check (state <> 'READY' or policy_epoch is not null);

-- The request path records the epoch it decided under. In-flight rows all carry it after the backfill above.
alter table exports add constraint exports_in_flight_has_epoch check (state not in ('REQUESTED', 'BUILDING') or requested_policy_epoch is not null);

-- Narrow failure path for the request transaction. Only the requester's own REQUESTED export moves, and only to one of
-- the codes a request can cause. The function is not a general update path: the app role still cannot update exports.
create or replace function app.fail_own_export(export_id uuid, code text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if app.current_account_id() is null then
    raise exception 'not permitted' using errcode = 'insufficient_privilege';
  end if;
  if code not in ('build_failed', 'storage_unavailable') then
    raise exception 'unsupported failure code' using errcode = 'invalid_parameter_value';
  end if;
  update exports
    set state = 'FAILED', failure_code = code, finished_at = now()
    where id = export_id and requester_id = app.current_account_id() and state = 'REQUESTED';
  get diagnostics n = row_count;
  return n = 1;
end $$;

revoke execute on function app.fail_own_export(uuid, text) from public;
grant execute on function app.fail_own_export(uuid, text) to posthumous_app;
