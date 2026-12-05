-- 0040 erasure DAG, append-only deletion_ledger, and orphaned-export sweep (Wave 4D / B08).
--
-- 1. Hardens erasure_requests, erasure_tasks, and deletion_ledger with least-privilege RLS, an append-only
--    guard on deletion_ledger (reusing app.forbid_mutation()), and non-content count columns only.
-- 2. Adds worker-only SECURITY DEFINER helpers for the durable erasure DAG:
--    - app.claim_erasure_request(uuid)
--    - app.complete_erasure_task(uuid, text, text)
--    - app.purge_subject_records(uuid)
--    - app.finalise_erasure_request(uuid, uuid, int, int)
-- 3. Adds worker-only orphaned-export sweep helpers (app.due_orphaned_export_objects, app.clear_orphaned_export_object)
--    so expireDueExports cleans up S3 objects left behind by FAILED or export_stale archives.

-- ---------- schema hardening ----------

alter table public.erasure_requests
  add column if not exists reason text check (reason is null or char_length(reason) <= 200),
  add column if not exists started_at timestamptz,
  add column if not exists error_code text check (error_code is null or error_code ~ '^[a-z0-9_]{1,64}$');

alter table public.erasure_requests drop constraint if exists erasure_requests_state_check;
alter table public.erasure_requests add constraint erasure_requests_state_check
  check (state in ('PENDING', 'RUNNING', 'REQUESTED', 'ACCESS_DENIED', 'PURGING', 'PURGE_PENDING', 'COMPLETED', 'FAILED'));

create index if not exists erasure_requests_subject_created
  on public.erasure_requests (subject_id, created_at desc);

alter table public.erasure_tasks
  add column if not exists error_code text check (error_code is null or error_code ~ '^[a-z0-9_]{1,64}$'),
  add column if not exists step_order int not null default 0,
  add column if not exists completed_at timestamptz;

alter table public.erasure_tasks drop constraint if exists erasure_tasks_state_check;
alter table public.erasure_tasks add constraint erasure_tasks_state_check
  check (state in ('PENDING', 'RUNNING', 'COMPLETED', 'DONE', 'PURGE_PENDING', 'FAILED', 'HELD'));

create index if not exists erasure_tasks_request_order
  on public.erasure_tasks (erasure_request_id, step_order, id);

-- Non-content proof counts only: zero subject content, prompts, transcripts, or keys in deletion_ledger.
alter table public.deletion_ledger
  add column if not exists erasure_request_id uuid,
  add column if not exists deleted_objects int not null default 0 check (deleted_objects >= 0),
  add column if not exists deleted_replicas int not null default 0 check (deleted_replicas >= 0);

-- Append-only guard on deletion_ledger so entries can never be updated or deleted.
drop trigger if exists deletion_ledger_append_only on public.deletion_ledger;
create trigger deletion_ledger_append_only
  before update or delete on public.deletion_ledger
  for each row execute function app.forbid_mutation();

-- ---------- row-level security ----------

-- Replace the overly broad app_member policy from 0006 with steward-only read/insert policies and scoped worker policies.
drop policy if exists app_member on public.erasure_requests;
drop policy if exists app_select on public.erasure_requests;
drop policy if exists app_insert on public.erasure_requests;
drop policy if exists worker_scope on public.erasure_requests;

create policy app_select on public.erasure_requests for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

create policy app_insert on public.erasure_requests for insert to posthumous_app
  with check (
    requester_id = app.current_account_id()
    and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
    and state = 'PENDING'
  );

create policy worker_scope on public.erasure_requests to posthumous_worker
  using (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id = app.job_subject_id()))
  with check (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id = app.job_subject_id()));

revoke update, delete on public.erasure_requests from posthumous_app;
revoke delete on public.erasure_requests from posthumous_worker;

drop policy if exists app_member on public.erasure_tasks;
drop policy if exists app_select on public.erasure_tasks;
drop policy if exists app_insert on public.erasure_tasks;
drop policy if exists worker_scope on public.erasure_tasks;

create policy app_select on public.erasure_tasks for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

create policy app_insert on public.erasure_tasks for insert to posthumous_app
  with check (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
    and state = 'PENDING'
  );

create policy worker_scope on public.erasure_tasks to posthumous_worker
  using (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id = app.job_subject_id()))
  with check (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id = app.job_subject_id()));

revoke update, delete on public.erasure_tasks from posthumous_app;
revoke delete on public.erasure_tasks from posthumous_worker;

drop policy if exists app_member on public.deletion_ledger;
drop policy if exists app_select on public.deletion_ledger;
drop policy if exists worker_scope on public.deletion_ledger;

create policy app_select on public.deletion_ledger for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

create policy worker_scope on public.deletion_ledger to posthumous_worker
  using (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id is null or subject_id = app.job_subject_id()))
  with check (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id is null or subject_id = app.job_subject_id()));

-- Only the worker finaliser inserts deletion_ledger rows; neither role may update or delete them.
revoke insert, update, delete on public.deletion_ledger from posthumous_app;
revoke update, delete on public.deletion_ledger from posthumous_worker;

-- ---------- worker-only erasure DAG helpers ----------

-- Claims a PENDING erasure request (PENDING -> RUNNING) and returns its scope so the worker can bind withJob.
create or replace function app.claim_erasure_request(p_request_id uuid)
returns table (workspace_id uuid, subject_id uuid, scope text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_job_ws uuid := app.job_workspace_id();
  v_zero_ws constant uuid := '00000000-0000-0000-0000-000000000000'::uuid;
begin
  if v_job_ws is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  return query
    update public.erasure_requests er
    set state = 'RUNNING',
        started_at = coalesce(er.started_at, now())
    where er.id = p_request_id
      and er.state = 'PENDING'
      and (v_job_ws = v_zero_ws or er.workspace_id = v_job_ws)
    returning er.workspace_id, er.subject_id, er.scope;
end $$;

-- Records task completion or failure. Failing any task marks the parent RUNNING request FAILED (fail-closed).
create or replace function app.complete_erasure_task(
  p_task_id uuid,
  p_status text,
  p_error_code text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job_ws uuid := app.job_workspace_id();
  v_zero_ws constant uuid := '00000000-0000-0000-0000-000000000000'::uuid;
  v_req_id uuid;
  v_err text;
begin
  if v_job_ws is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  if p_status not in ('COMPLETED', 'FAILED') then
    raise exception 'unsupported erasure task status' using errcode = 'invalid_parameter_value';
  end if;
  if p_error_code is not null and p_error_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid error code' using errcode = 'invalid_parameter_value';
  end if;
  v_err := case when p_status = 'FAILED' then coalesce(p_error_code, 'task_failed') else null end;

  update public.erasure_tasks t
  set state = p_status,
      error_code = v_err,
      attempts = t.attempts + 1,
      updated_at = now(),
      completed_at = case when p_status = 'COMPLETED' then now() else t.completed_at end
  where t.id = p_task_id
    and t.state in ('PENDING', 'RUNNING', 'FAILED')
    and (v_job_ws = v_zero_ws or t.workspace_id = v_job_ws)
  returning t.erasure_request_id into v_req_id;

  if v_req_id is null then
    return false;
  end if;

  if p_status = 'FAILED' then
    update public.erasure_requests er
    set state = 'FAILED',
        error_code = v_err
    where er.id = v_req_id
      and er.state = 'RUNNING';
  end if;

  return true;
end $$;

-- Purges a DELETION_PENDING subject's content records in foreign-key-safe order.
-- Preserves append-only compliance records (audit_events, consent_events, deletion_ledger, erasure_requests, erasure_tasks).
create or replace function app.purge_subject_records(p_subject_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job_ws uuid := app.job_workspace_id();
  v_job_subj uuid := app.job_subject_id();
  v_ws uuid;
  v_state text;
  v_deleted int := 0;
  v_n int;
begin
  if v_job_ws is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;

  select s.workspace_id, s.lifecycle_state into v_ws, v_state
  from public.subjects s
  where s.id = p_subject_id
  for update;

  if v_ws is null then
    raise exception 'unknown subject' using errcode = 'no_data_found';
  end if;
  if v_ws <> v_job_ws or (v_job_subj is not null and v_job_subj <> p_subject_id) then
    raise exception 'worker scope mismatch' using errcode = 'insufficient_privilege';
  end if;
  if v_state <> 'DELETION_PENDING' then
    raise exception 'subject must be in DELETION_PENDING to purge records' using errcode = 'check_violation';
  end if;

  -- Mark all blobs referenced by this subject as PURGED before removing referencing rows.
  update public.blobs b
  set state = 'PURGED'
  where b.workspace_id = v_ws
    and b.state <> 'PURGED'
    and (
      b.id in (select original_blob_id from public.assets where subject_id = p_subject_id and original_blob_id is not null)
      or b.id in (select blob_id from public.derivatives where subject_id = p_subject_id and blob_id is not null)
      or b.id in (select blob_id from public.uploads where subject_id = p_subject_id and blob_id is not null)
      or b.id in (select restricted_blob_id from public.biometric_refs where subject_id = p_subject_id and restricted_blob_id is not null)
      or b.id in (select manifest_blob_id from public.snapshots where subject_id = p_subject_id and manifest_blob_id is not null)
      or b.id in (select blob_id from public.exports where subject_id = p_subject_id and blob_id is not null)
    );

  -- Detach active snapshot pointer so snapshots can be deleted.
  update public.subjects set active_snapshot_id = null where id = p_subject_id and workspace_id = v_ws;

  -- Clear storage pointers on export metadata rows (objects already deleted in storage_objects stage).
  update public.exports e
  set state = case
        when e.state = 'READY' then 'EXPIRED'
        when e.state in ('REQUESTED', 'BUILDING') then 'FAILED'
        else e.state
      end,
      failure_code = case
        when e.state in ('REQUESTED', 'BUILDING') then coalesce(e.failure_code, 'subject_closed')
        else e.failure_code
      end,
      finished_at = coalesce(e.finished_at, now()),
      object_key = null,
      bucket = null
  where e.subject_id = p_subject_id and e.workspace_id = v_ws;

  -- Conversation turns and session content.
  delete from public.session_events
    where session_id in (select id from public.sessions where subject_id = p_subject_id and workspace_id = v_ws);
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.turn_steps
    where turn_id in (
      select t.id from public.turns t
      join public.sessions s on s.id = t.session_id
      where s.subject_id = p_subject_id and s.workspace_id = v_ws
    );
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  update public.model_runs set turn_id = null
    where turn_id in (
      select t.id from public.turns t
      join public.sessions s on s.id = t.session_id
      where s.subject_id = p_subject_id and s.workspace_id = v_ws
    );

  delete from public.turns
    where session_id in (select id from public.sessions where subject_id = p_subject_id and workspace_id = v_ws);
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  update public.sessions
    set state = 'CLOSED', close_reason = 'subject.erased', summary = null, snapshot_id = null, closed_at = coalesce(closed_at, now())
    where subject_id = p_subject_id and workspace_id = v_ws;

  -- Retrieval units, embeddings, snapshots, and persona versions.
  delete from public.retrieval_units where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.snapshot_members
    where snapshot_id in (select id from public.snapshots where subject_id = p_subject_id and workspace_id = v_ws);
  update public.eval_runs set snapshot_id = null
    where snapshot_id in (select id from public.snapshots where subject_id = p_subject_id and workspace_id = v_ws);
  delete from public.snapshots where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.persona_versions where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  -- Claims, events, entities, segments, derivatives, capture, review, and assets.
  delete from public.event_claims
    where event_id in (select id from public.events where subject_id = p_subject_id and workspace_id = v_ws);
  delete from public.events where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.claim_edges
    where claim_id in (select id from public.claims where subject_id = p_subject_id and workspace_id = v_ws)
       or other_claim_id in (select id from public.claims where subject_id = p_subject_id and workspace_id = v_ws);
  delete from public.claim_evidence
    where claim_id in (select id from public.claims where subject_id = p_subject_id and workspace_id = v_ws);
  update public.claims set supersedes_id = null where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.claims where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.entity_aliases
    where entity_id in (select id from public.person_entities where subject_id = p_subject_id and workspace_id = v_ws);
  delete from public.relationships where subject_id = p_subject_id and workspace_id = v_ws;

  update public.segments set supersedes_id = null where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.segments where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.speaker_clusters where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.person_entities where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  update public.derivatives set parent_derivative_id = null where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.derivatives where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.capture_responses where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.capture_sessions where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.review_items where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.uploads where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.biometric_refs where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.voice_samples where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  delete from public.asset_versions
    where asset_id in (select id from public.assets where subject_id = p_subject_id and workspace_id = v_ws);
  update public.assets set parent_asset_id = null where subject_id = p_subject_id and workspace_id = v_ws;
  delete from public.assets where subject_id = p_subject_id and workspace_id = v_ws;
  get diagnostics v_n = row_count; v_deleted := v_deleted + v_n;

  return v_deleted;
end $$;

-- Finalises an erasure request once all upstream tasks have succeeded:
-- writes an immutable non-content deletion_ledger row (counts only), transitions subject DELETION_PENDING -> DELETED
-- through subjects_guard, bumps policy_epoch, and marks the erasure request COMPLETED.
create or replace function app.finalise_erasure_request(
  p_request_id uuid,
  p_subject_id uuid,
  p_deleted_objects int,
  p_deleted_replicas int
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job_ws uuid := app.job_workspace_id();
  v_job_subj uuid := app.job_subject_id();
  v_req public.erasure_requests%rowtype;
  v_epoch bigint;
begin
  if v_job_ws is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  if p_deleted_objects is null or p_deleted_objects < 0
     or p_deleted_replicas is null or p_deleted_replicas < 0 then
    raise exception 'deletion counts must be non-negative' using errcode = 'invalid_parameter_value';
  end if;

  select * into v_req
  from public.erasure_requests er
  where er.id = p_request_id
    and er.subject_id = p_subject_id
  for update;

  if not found then
    raise exception 'erasure request not found' using errcode = 'no_data_found';
  end if;
  if v_req.workspace_id <> v_job_ws or (v_job_subj is not null and v_job_subj <> p_subject_id) then
    raise exception 'worker scope mismatch' using errcode = 'insufficient_privilege';
  end if;
  if v_req.state <> 'RUNNING' then
    raise exception 'erasure request is not running' using errcode = 'check_violation';
  end if;

  -- Fail closed: every upstream stage must be COMPLETED before finalisation.
  if exists (
    select 1 from public.erasure_tasks t
    where t.erasure_request_id = p_request_id
      and t.target_type <> 'deletion_ledger'
      and t.state <> 'COMPLETED'
  ) then
    raise exception 'cannot finalise erasure with incomplete upstream tasks' using errcode = 'check_violation';
  end if;

  insert into public.deletion_ledger (
    workspace_id, subject_id, target_type, target_id,
    erasure_request_id, deleted_objects, deleted_replicas
  ) values (
    v_req.workspace_id, p_subject_id, 'SUBJECT', p_subject_id,
    p_request_id, p_deleted_objects, p_deleted_replicas
  )
  on conflict (target_type, target_id) do nothing;

  update public.erasure_tasks t
  set state = 'COMPLETED',
      error_code = null,
      attempts = t.attempts + 1,
      updated_at = now(),
      completed_at = now()
  where t.erasure_request_id = p_request_id
    and t.target_type = 'deletion_ledger'
    and t.state in ('PENDING', 'RUNNING');

  -- Transition DELETION_PENDING -> DELETED through the existing lifecycle guard trigger.
  update public.subjects s
  set lifecycle_state = 'DELETED'
  where s.id = p_subject_id
    and s.workspace_id = v_req.workspace_id
    and s.lifecycle_state = 'DELETION_PENDING'
  returning s.policy_epoch into v_epoch;

  if v_epoch is null then
    raise exception 'subject must be in DELETION_PENDING to finalise erasure' using errcode = 'check_violation';
  end if;

  -- Explicit policy_epoch bump in the same transaction for the erasure completion event (Invariant 3).
  v_epoch := app.bump_policy_epoch(p_subject_id, 'erasure.completed');

  update public.erasure_requests er
  set state = 'COMPLETED',
      completed_at = now(),
      error_code = null
  where er.id = p_request_id;

  insert into public.audit_events (
    workspace_id, actor_id, action, target_type, target_id, result, policy_epoch
  ) values (
    v_req.workspace_id, v_req.requester_id, 'erasure.completed', 'subject', p_subject_id, 'OK', v_epoch
  );

  return v_epoch;
end $$;

-- ---------- worker-only orphaned-export sweep helpers ----------

-- Lists S3 objects belonging to FAILED or stale exports (including export_stale where the subject's policy_epoch
-- has moved past the archive's policy_epoch, or in-flight builds older than 60 minutes) that still carry an object_key.
create or replace function app.due_orphaned_export_objects(p_limit int)
returns table (export_id uuid, bucket text, object_key text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  return query
    select e.id, e.bucket, e.object_key
    from public.exports e
    join public.subjects s on s.id = e.subject_id and s.workspace_id = e.workspace_id
    where e.object_key is not null
      and (
        e.state = 'FAILED'
        or (e.state = 'READY' and e.policy_epoch is not null and s.policy_epoch > e.policy_epoch)
        or (e.state in ('REQUESTED', 'BUILDING') and e.created_at < now() - interval '60 minutes')
      )
    order by e.created_at
    limit greatest(1, least(coalesce(p_limit, 25), 100));
end $$;

-- Clears object_key/bucket (and finalises stale state) only after the S3 object has been deleted.
create or replace function app.clear_orphaned_export_object(p_export uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare n int;
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  update public.exports e
  set
    state = case
      when e.state = 'READY' then 'EXPIRED'
      when e.state in ('REQUESTED', 'BUILDING') then 'FAILED'
      else e.state
    end,
    failure_code = case
      when e.state in ('REQUESTED', 'BUILDING') then coalesce(e.failure_code, 'build_timeout')
      else e.failure_code
    end,
    finished_at = coalesce(e.finished_at, now()),
    object_key = null,
    bucket = null
  from public.subjects s
  where e.id = p_export
    and s.id = e.subject_id
    and s.workspace_id = e.workspace_id
    and e.object_key is not null
    and (
      e.state = 'FAILED'
      or (e.state = 'READY' and e.policy_epoch is not null and s.policy_epoch > e.policy_epoch)
      or (e.state in ('REQUESTED', 'BUILDING') and e.created_at < now() - interval '60 minutes')
    );
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- ---------- function grants (worker-only) ----------

revoke all on function app.claim_erasure_request(uuid) from public, posthumous_app;
revoke all on function app.complete_erasure_task(uuid, text, text) from public, posthumous_app;
revoke all on function app.purge_subject_records(uuid) from public, posthumous_app;
revoke all on function app.finalise_erasure_request(uuid, uuid, int, int) from public, posthumous_app;
revoke all on function app.due_orphaned_export_objects(int) from public, posthumous_app;
revoke all on function app.clear_orphaned_export_object(uuid) from public, posthumous_app;

grant execute on function app.claim_erasure_request(uuid) to posthumous_worker;
grant execute on function app.complete_erasure_task(uuid, text, text) to posthumous_worker;
grant execute on function app.purge_subject_records(uuid) to posthumous_worker;
grant execute on function app.finalise_erasure_request(uuid, uuid, int, int) to posthumous_worker;
grant execute on function app.due_orphaned_export_objects(int) to posthumous_worker;
grant execute on function app.clear_orphaned_export_object(uuid) to posthumous_worker;
