-- 0046 enterprise RLS hardening (14 base tables), stuck-erasure reclaim + durable per-stage counts,
-- invitation & GDPR residual PII hardening, and app.bump_policy_epoch role scoping (Wave 17A).
--
-- Forward-only and idempotent (DROP POLICY IF EXISTS / ADD COLUMN IF NOT EXISTS / CREATE OR REPLACE FUNCTION).

-- ============================================================================
-- Part A: Least-privilege RLS on 14 base tables (replace 0006 app_member)
-- ============================================================================
-- posthumous_worker retains its workspace/subject-scoped worker_scope policies from 0006.
-- posthumous_app loses broad app_member access and DELETE on all 14 tables.

-- 1. biometric_refs (workspace_id, subject_id)
drop policy if exists app_member on public.biometric_refs;
drop policy if exists app_select on public.biometric_refs;
drop policy if exists app_insert on public.biometric_refs;
drop policy if exists app_update on public.biometric_refs;

create policy app_select on public.biometric_refs for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));
create policy app_insert on public.biometric_refs for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id));
create policy app_update on public.biometric_refs for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

revoke delete on public.biometric_refs from posthumous_app;

-- 2. blobs (workspace_id only; stewards and contributing story uploaders insert/read, never VIEWER)
drop policy if exists app_member on public.blobs;
drop policy if exists app_select on public.blobs;
drop policy if exists app_insert on public.blobs;
drop policy if exists app_update on public.blobs;

create policy app_select on public.blobs for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR']));
create policy app_insert on public.blobs for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR']));
create policy app_update on public.blobs for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR']))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR']));

revoke delete on public.blobs from posthumous_app;

-- 3. uploads (workspace_id, subject_id, created_by)
drop policy if exists app_member on public.uploads;
drop policy if exists app_select on public.uploads;
drop policy if exists app_insert on public.uploads;
drop policy if exists app_update on public.uploads;

create policy app_select on public.uploads for select to posthumous_app
  using (
    (created_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR'], subject_id))
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
  );
create policy app_insert on public.uploads for insert to posthumous_app
  with check (
    created_by = app.current_account_id()
    and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], subject_id)
  );
create policy app_update on public.uploads for update to posthumous_app
  using (
    (created_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], subject_id))
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
  )
  with check (
    (created_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], subject_id))
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
  );

revoke delete on public.uploads from posthumous_app;

-- 4. asset_versions (workspace_id, asset_id; SELECT delegates to parent assets RLS so VIEWER sees approved visible stories)
drop policy if exists app_member on public.asset_versions;
drop policy if exists app_select on public.asset_versions;
drop policy if exists app_insert on public.asset_versions;
drop policy if exists app_update on public.asset_versions;

create policy app_select on public.asset_versions for select to posthumous_app
  using (
    exists (
      select 1 from public.assets a
      where a.id = asset_versions.asset_id
        and a.workspace_id = asset_versions.workspace_id
    )
  );
create policy app_insert on public.asset_versions for insert to posthumous_app
  with check (
    exists (
      select 1 from public.assets a
      where a.id = asset_versions.asset_id
        and a.workspace_id = asset_versions.workspace_id
        and (
          (a.uploader_id = app.current_account_id() and app.has_role(a.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], a.subject_id))
          or app.has_role(a.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], a.subject_id)
        )
    )
  );
create policy app_update on public.asset_versions for update to posthumous_app
  using (
    exists (
      select 1 from public.assets a
      where a.id = asset_versions.asset_id
        and a.workspace_id = asset_versions.workspace_id
        and app.has_role(a.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], a.subject_id)
    )
  )
  with check (
    exists (
      select 1 from public.assets a
      where a.id = asset_versions.asset_id
        and a.workspace_id = asset_versions.workspace_id
        and app.has_role(a.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], a.subject_id)
    )
  );

revoke delete on public.asset_versions from posthumous_app;

-- 5. snapshots (workspace_id, subject_id; listeners read PUBLISHED snapshots only, stewards manage lifecycle)
drop policy if exists app_member on public.snapshots;
drop policy if exists app_select on public.snapshots;
drop policy if exists app_insert on public.snapshots;
drop policy if exists app_update on public.snapshots;

create policy app_select on public.snapshots for select to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'TRUST_OPERATOR'], subject_id)
    or (status = 'PUBLISHED' and app.is_member(workspace_id))
  );
create policy app_insert on public.snapshots for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));
create policy app_update on public.snapshots for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));

revoke delete on public.snapshots from posthumous_app;

-- 6. snapshot_members (workspace_id, snapshot_id; steward-only under posthumous_app)
drop policy if exists app_member on public.snapshot_members;
drop policy if exists app_select on public.snapshot_members;
drop policy if exists app_insert on public.snapshot_members;
drop policy if exists app_update on public.snapshot_members;

create policy app_select on public.snapshot_members for select to posthumous_app
  using (
    exists (
      select 1 from public.snapshots s
      where s.id = snapshot_members.snapshot_id
        and s.workspace_id = snapshot_members.workspace_id
        and app.has_role(s.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], s.subject_id)
    )
  );
create policy app_insert on public.snapshot_members for insert to posthumous_app
  with check (
    exists (
      select 1 from public.snapshots s
      where s.id = snapshot_members.snapshot_id
        and s.workspace_id = snapshot_members.workspace_id
        and app.has_role(s.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], s.subject_id)
    )
  );
create policy app_update on public.snapshot_members for update to posthumous_app
  using (
    exists (
      select 1 from public.snapshots s
      where s.id = snapshot_members.snapshot_id
        and s.workspace_id = snapshot_members.workspace_id
        and app.has_role(s.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], s.subject_id)
    )
  )
  with check (
    exists (
      select 1 from public.snapshots s
      where s.id = snapshot_members.snapshot_id
        and s.workspace_id = snapshot_members.workspace_id
        and app.has_role(s.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], s.subject_id)
    )
  );

revoke delete on public.snapshot_members from posthumous_app;

-- 7. persona_versions (workspace_id, subject_id; listeners read APPROVED profiles only, stewards approve/retire)
drop policy if exists app_member on public.persona_versions;
drop policy if exists app_select on public.persona_versions;
drop policy if exists app_insert on public.persona_versions;
drop policy if exists app_update on public.persona_versions;

create policy app_select on public.persona_versions for select to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
    or (state = 'APPROVED' and app.is_member(workspace_id))
  );
create policy app_insert on public.persona_versions for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));
create policy app_update on public.persona_versions for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));

revoke delete on public.persona_versions from posthumous_app;

-- 8. workflow_jobs (workspace_id, nullable subject_id; stewards & contributors enqueue PENDING jobs, never VIEWER)
drop policy if exists app_member on public.workflow_jobs;
drop policy if exists app_select on public.workflow_jobs;
drop policy if exists app_insert on public.workflow_jobs;
drop policy if exists app_update on public.workflow_jobs;

create policy app_select on public.workflow_jobs for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR', 'TRUST_OPERATOR'], subject_id));
create policy app_insert on public.workflow_jobs for insert to posthumous_app
  with check (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR'], subject_id)
    and state = 'PENDING'
  );
create policy app_update on public.workflow_jobs for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

revoke delete on public.workflow_jobs from posthumous_app;

-- 9. review_items (workspace_id, subject_id; steward/reviewer only)
drop policy if exists app_member on public.review_items;
drop policy if exists app_select on public.review_items;
drop policy if exists app_insert on public.review_items;
drop policy if exists app_update on public.review_items;

create policy app_select on public.review_items for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));
create policy app_insert on public.review_items for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));
create policy app_update on public.review_items for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));

revoke delete on public.review_items from posthumous_app;

-- 10. speaker_clusters (workspace_id, subject_id; steward/reviewer only)
drop policy if exists app_member on public.speaker_clusters;
drop policy if exists app_select on public.speaker_clusters;
drop policy if exists app_insert on public.speaker_clusters;
drop policy if exists app_update on public.speaker_clusters;

create policy app_select on public.speaker_clusters for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));
create policy app_insert on public.speaker_clusters for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));
create policy app_update on public.speaker_clusters for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));

revoke delete on public.speaker_clusters from posthumous_app;

-- 11. claim_evidence (workspace_id, claim_id, segment_id; SELECT delegates to claims & segments RLS, writes steward-only)
drop policy if exists app_member on public.claim_evidence;
drop policy if exists app_select on public.claim_evidence;
drop policy if exists app_insert on public.claim_evidence;
drop policy if exists app_update on public.claim_evidence;

create policy app_select on public.claim_evidence for select to posthumous_app
  using (
    exists (
      select 1 from public.claims c
      where c.id = claim_evidence.claim_id
        and c.workspace_id = claim_evidence.workspace_id
        and app.has_role(claim_evidence.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
    or (
      exists (
        select 1 from public.claims c
        where c.id = claim_evidence.claim_id
          and c.workspace_id = claim_evidence.workspace_id
      )
      and exists (
        select 1 from public.segments s
        where s.id = claim_evidence.segment_id
          and s.workspace_id = claim_evidence.workspace_id
      )
    )
  );
create policy app_insert on public.claim_evidence for insert to posthumous_app
  with check (
    exists (
      select 1 from public.claims c
      where c.id = claim_evidence.claim_id
        and c.workspace_id = claim_evidence.workspace_id
        and app.has_role(claim_evidence.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  );
create policy app_update on public.claim_evidence for update to posthumous_app
  using (
    exists (
      select 1 from public.claims c
      where c.id = claim_evidence.claim_id
        and c.workspace_id = claim_evidence.workspace_id
        and app.has_role(claim_evidence.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  )
  with check (
    exists (
      select 1 from public.claims c
      where c.id = claim_evidence.claim_id
        and c.workspace_id = claim_evidence.workspace_id
        and app.has_role(claim_evidence.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  );

revoke delete on public.claim_evidence from posthumous_app;

-- 12. event_claims (workspace_id, event_id, claim_id; SELECT delegates to events & claims RLS, writes steward-only)
drop policy if exists app_member on public.event_claims;
drop policy if exists app_select on public.event_claims;
drop policy if exists app_insert on public.event_claims;
drop policy if exists app_update on public.event_claims;

create policy app_select on public.event_claims for select to posthumous_app
  using (
    exists (
      select 1 from public.events e
      where e.id = event_claims.event_id
        and e.workspace_id = event_claims.workspace_id
        and app.has_role(event_claims.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
    or (
      exists (
        select 1 from public.events e
        where e.id = event_claims.event_id
          and e.workspace_id = event_claims.workspace_id
      )
      and exists (
        select 1 from public.claims c
        where c.id = event_claims.claim_id
          and c.workspace_id = event_claims.workspace_id
      )
    )
  );
create policy app_insert on public.event_claims for insert to posthumous_app
  with check (
    exists (
      select 1 from public.events e
      where e.id = event_claims.event_id
        and e.workspace_id = event_claims.workspace_id
        and app.has_role(event_claims.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
    and exists (
      select 1 from public.claims c
      where c.id = event_claims.claim_id
        and c.workspace_id = event_claims.workspace_id
        and app.has_role(event_claims.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  );
create policy app_update on public.event_claims for update to posthumous_app
  using (
    exists (
      select 1 from public.events e
      where e.id = event_claims.event_id
        and e.workspace_id = event_claims.workspace_id
        and app.has_role(event_claims.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
    and exists (
      select 1 from public.claims c
      where c.id = event_claims.claim_id
        and c.workspace_id = event_claims.workspace_id
        and app.has_role(event_claims.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  )
  with check (
    exists (
      select 1 from public.events e
      where e.id = event_claims.event_id
        and e.workspace_id = event_claims.workspace_id
        and app.has_role(event_claims.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], e.subject_id)
    )
    and exists (
      select 1 from public.claims c
      where c.id = event_claims.claim_id
        and c.workspace_id = event_claims.workspace_id
        and app.has_role(event_claims.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], c.subject_id)
    )
  );

revoke delete on public.event_claims from posthumous_app;

-- 13. capture_sessions (workspace_id, subject_id, created_by; stewards & own contributor sessions, never VIEWER)
drop policy if exists app_member on public.capture_sessions;
drop policy if exists app_select on public.capture_sessions;
drop policy if exists app_insert on public.capture_sessions;
drop policy if exists app_update on public.capture_sessions;

create policy app_select on public.capture_sessions for select to posthumous_app
  using (
    (created_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR'], subject_id))
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
  );
create policy app_insert on public.capture_sessions for insert to posthumous_app
  with check (
    created_by = app.current_account_id()
    and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], subject_id)
  );
create policy app_update on public.capture_sessions for update to posthumous_app
  using (
    (created_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], subject_id))
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
  )
  with check (
    (created_by = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], subject_id))
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
  );

revoke delete on public.capture_sessions from posthumous_app;

-- 14. capture_responses (workspace_id, subject_id, capture_session_id; stewards & own contributor session, never VIEWER)
drop policy if exists app_member on public.capture_responses;
drop policy if exists app_select on public.capture_responses;
drop policy if exists app_insert on public.capture_responses;
drop policy if exists app_update on public.capture_responses;

create policy app_select on public.capture_responses for select to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
    or exists (
      select 1 from public.capture_sessions cs
      where cs.id = capture_responses.capture_session_id
        and cs.workspace_id = capture_responses.workspace_id
        and cs.created_by = app.current_account_id()
        and app.has_role(capture_responses.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], capture_responses.subject_id)
    )
  );
create policy app_insert on public.capture_responses for insert to posthumous_app
  with check (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
    or exists (
      select 1 from public.capture_sessions cs
      where cs.id = capture_responses.capture_session_id
        and cs.workspace_id = capture_responses.workspace_id
        and cs.created_by = app.current_account_id()
        and app.has_role(capture_responses.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], capture_responses.subject_id)
    )
  );
create policy app_update on public.capture_responses for update to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
    or exists (
      select 1 from public.capture_sessions cs
      where cs.id = capture_responses.capture_session_id
        and cs.workspace_id = capture_responses.workspace_id
        and cs.created_by = app.current_account_id()
        and app.has_role(capture_responses.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], capture_responses.subject_id)
    )
  )
  with check (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
    or exists (
      select 1 from public.capture_sessions cs
      where cs.id = capture_responses.capture_session_id
        and cs.workspace_id = capture_responses.workspace_id
        and cs.created_by = app.current_account_id()
        and app.has_role(capture_responses.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], capture_responses.subject_id)
    )
  );

revoke delete on public.capture_responses from posthumous_app;

-- ============================================================================
-- Part B: Stuck erasure reclaim + durable per-stage deleted counts
-- ============================================================================

alter table public.erasure_tasks
  add column if not exists deleted_count integer not null default 0 check (deleted_count >= 0);

alter table public.erasure_requests
  add column if not exists updated_at timestamptz;

update public.erasure_requests
set updated_at = coalesce(completed_at, started_at, created_at)
where updated_at is null;

alter table public.erasure_requests
  alter column updated_at set default now(),
  alter column updated_at set not null;

-- Selects retryable FAILED requests (attempts < max, past cooldown), stuck PENDING requests (> 5 min),
-- and stale RUNNING requests (> 20 min since last progress update).
create or replace function app.due_retryable_erasure_requests(
  p_limit int default 10,
  p_max_attempts int default 5,
  p_cooldown_minutes int default 5
)
returns table (
  request_id uuid,
  workspace_id uuid,
  subject_id uuid,
  state text,
  failed_attempts int,
  last_updated_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 10), 100));
  v_max_attempts int := greatest(1, least(coalesce(p_max_attempts, 5), 100));
  v_cooldown_mins int := greatest(0, least(coalesce(p_cooldown_minutes, 5), 10080));
begin
  if app.job_workspace_id() is null then
    raise exception 'worker scope required' using errcode = 'insufficient_privilege';
  end if;
  return query
    with candidates as (
      select
        er.id as request_id,
        er.workspace_id,
        er.subject_id,
        er.state,
        max(t.attempts)::int as failed_attempts,
        max(t.updated_at) as last_updated_at
      from public.erasure_requests er
      join public.erasure_tasks t
        on t.erasure_request_id = er.id
       and t.workspace_id = er.workspace_id
       and t.state = 'FAILED'
      where er.state = 'FAILED'
      group by er.id, er.workspace_id, er.subject_id, er.state
      having max(t.attempts) < v_max_attempts
         and max(t.updated_at) < now() - make_interval(mins => v_cooldown_mins)

      union all

      select
        er.id as request_id,
        er.workspace_id,
        er.subject_id,
        er.state,
        coalesce((
          select max(t.attempts)::int from public.erasure_tasks t
          where t.erasure_request_id = er.id and t.workspace_id = er.workspace_id
        ), 0) as failed_attempts,
        er.created_at as last_updated_at
      from public.erasure_requests er
      where er.state = 'PENDING'
        and er.created_at < now() - interval '5 minutes'

      union all

      select
        er.id as request_id,
        er.workspace_id,
        er.subject_id,
        er.state,
        coalesce((
          select max(t.attempts)::int from public.erasure_tasks t
          where t.erasure_request_id = er.id and t.workspace_id = er.workspace_id
        ), 0) as failed_attempts,
        er.updated_at as last_updated_at
      from public.erasure_requests er
      where er.state = 'RUNNING'
        and er.updated_at < now() - interval '20 minutes'
        and coalesce((
          select max(t.attempts)::int from public.erasure_tasks t
          where t.erasure_request_id = er.id and t.workspace_id = er.workspace_id
        ), 0) < v_max_attempts
    )
    select
      c.request_id,
      c.workspace_id,
      c.subject_id,
      c.state,
      c.failed_attempts,
      c.last_updated_at
    from candidates c
    order by c.last_updated_at asc
    limit v_limit;
end $$;

-- Atomically claims PENDING, retryable FAILED, or stale RUNNING (> 20 min) requests.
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
        started_at = coalesce(er.started_at, now()),
        updated_at = now(),
        error_code = null
    where er.id = p_request_id
      and (
        er.state in ('PENDING', 'FAILED')
        or (er.state = 'RUNNING' and er.updated_at < now() - interval '20 minutes')
      )
      and (v_job_ws = v_zero_ws or er.workspace_id = v_job_ws)
    returning er.workspace_id, er.subject_id, er.scope;
end $$;

-- Drop the 3-arg overload from 0040 so 3-arg and 4-arg callers resolve unambiguously to the default-0 signature.
drop function if exists app.complete_erasure_task(uuid, text, text);

create or replace function app.complete_erasure_task(
  p_task_id uuid,
  p_status text,
  p_error_code text default null,
  p_deleted_count int default 0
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
  v_count int := coalesce(p_deleted_count, 0);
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
  if v_count < 0 then
    raise exception 'deleted count must be non-negative' using errcode = 'invalid_parameter_value';
  end if;
  v_err := case when p_status = 'FAILED' then coalesce(p_error_code, 'task_failed') else null end;

  update public.erasure_tasks t
  set state = p_status,
      error_code = v_err,
      attempts = t.attempts + 1,
      deleted_count = t.deleted_count + v_count,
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
        error_code = v_err,
        updated_at = now()
    where er.id = v_req_id
      and er.state = 'RUNNING';
  else
    update public.erasure_requests er
    set updated_at = now()
    where er.id = v_req_id
      and er.state = 'RUNNING';
  end if;

  return true;
end $$;

-- Finalises erasure using durable per-stage counts from erasure_tasks (preserved across retries).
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
  v_task_objects int := 0;
  v_task_replicas int := 0;
  v_final_objects int;
  v_final_replicas int;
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

  select
    coalesce(sum(t.deleted_count) filter (where t.target_type = 'storage_objects'), 0)::int,
    coalesce(sum(t.deleted_count) filter (where t.target_type = 'voice_replicas'), 0)::int
  into v_task_objects, v_task_replicas
  from public.erasure_tasks t
  where t.erasure_request_id = p_request_id
    and t.workspace_id = v_req.workspace_id;

  v_final_objects := greatest(p_deleted_objects, v_task_objects);
  v_final_replicas := greatest(p_deleted_replicas, v_task_replicas);

  insert into public.deletion_ledger (
    workspace_id, subject_id, target_type, target_id,
    erasure_request_id, deleted_objects, deleted_replicas
  ) values (
    v_req.workspace_id, p_subject_id, 'SUBJECT', p_subject_id,
    p_request_id, v_final_objects, v_final_replicas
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
    and t.state in ('PENDING', 'RUNNING', 'FAILED');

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
  v_epoch := app._bump_epoch(p_subject_id, 'erasure.completed');

  update public.erasure_requests er
  set state = 'COMPLETED',
      completed_at = now(),
      updated_at = now(),
      error_code = null
  where er.id = p_request_id;

  insert into public.audit_events (
    workspace_id, actor_id, action, target_type, target_id, result, policy_epoch
  ) values (
    v_req.workspace_id, v_req.requester_id, 'erasure.completed', 'subject', p_subject_id, 'OK', v_epoch
  );

  return v_epoch;
end $$;

revoke all on function app.due_retryable_erasure_requests(int, int, int) from public, posthumous_app;
revoke all on function app.claim_erasure_request(uuid) from public, posthumous_app;
revoke all on function app.complete_erasure_task(uuid, text, text, int) from public, posthumous_app;
revoke all on function app.finalise_erasure_request(uuid, uuid, int, int) from public, posthumous_app;

grant execute on function app.due_retryable_erasure_requests(int, int, int) to posthumous_worker;
grant execute on function app.claim_erasure_request(uuid) to posthumous_worker;
grant execute on function app.complete_erasure_task(uuid, text, text, int) to posthumous_worker;
grant execute on function app.finalise_erasure_request(uuid, uuid, int, int) to posthumous_worker;

-- ============================================================================
-- Part C: Invitation hardening & GDPR residual PII scrub on erasure
-- ============================================================================

-- Refuse signed-out preview when the subject is FROZEN, DELETION_PENDING, or DELETED.
create or replace function app.peek_invitation(p_token_sha256 text)
returns table (
  subject_display_name text,
  keeper_display_name text,
  voice_active boolean,
  invite_label text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare inv public.invitations%rowtype;
begin
  select * into inv
  from public.invitations
  where token_sha256 = p_token_sha256;
  if not found
     or inv.revoked_at is not null
     or inv.accepted_at is not null
     or inv.expires_at <= now() then
    return;
  end if;
  return query
  select
    s.display_name,
    a.display_name,
    exists (
      select 1 from public.replicas r
      where r.subject_id = inv.subject_id
        and r.modality = 'VOICE'
        and r.state = 'ACTIVE'
    ),
    inv.invite_label,
    inv.expires_at
  from public.subjects s
  left join public.accounts a on a.id = inv.created_by
  where s.id = inv.subject_id
    and s.lifecycle_state not in ('FROZEN', 'DELETION_PENDING', 'DELETED');
end $$;

revoke all on function app.peek_invitation(text) from public;
grant execute on function app.peek_invitation(text) to posthumous_app;

-- Enforce case-insensitive invited_email match when set, return actual invitation role, and use internal app._bump_epoch.
drop function if exists app.accept_invitation(text);

create or replace function app.accept_invitation(p_token_sha256 text)
returns table (
  invitation_id uuid,
  workspace_id uuid,
  subject_id uuid,
  role text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invitations%rowtype;
  me uuid := app.current_account_id();
  v_email text;
  mid uuid;
begin
  if me is null then
    raise exception 'no verified account' using errcode = 'insufficient_privilege';
  end if;

  select * into inv from public.invitations where token_sha256 = p_token_sha256 for update;
  if not found or inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at <= now() then
    raise exception 'invitation not valid' using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1 from public.subjects s
    where s.id = inv.subject_id
      and s.lifecycle_state in ('FROZEN', 'DELETION_PENDING', 'DELETED')
  ) then
    raise exception 'memorial is not open to new people' using errcode = 'invalid_parameter_value';
  end if;

  if inv.invited_email is not null then
    select a.email::text into v_email from public.accounts a where a.id = me;
    if v_email is null or lower(trim(v_email)) <> lower(trim(inv.invited_email::text)) then
      raise exception 'invitation_email_mismatch'
        using errcode = 'insufficient_privilege',
              detail = 'invitation_email_mismatch';
    end if;
  end if;

  update public.invitations set accepted_by = me, accepted_at = now() where id = inv.id;

  insert into public.memberships (workspace_id, account_id, subject_id, role, granted_by)
    values (inv.workspace_id, me, inv.subject_id, inv.role, inv.created_by)
    on conflict do nothing returning id into mid;

  if inv.audience_id is not null then
    insert into public.audience_members (audience_id, workspace_id, account_id)
      values (inv.audience_id, inv.workspace_id, me)
      on conflict (audience_id, account_id) do update set revoked_at = null, valid_from = now();
  end if;

  insert into public.grants (workspace_id, subject_id, grantee_account_id, action, audience_id, granted_by)
    select inv.workspace_id, inv.subject_id, me, a.action, inv.audience_id, inv.created_by
    from (values ('MEMORIAL_TEXT', inv.grant_memorial_text), ('MEMORIAL_VOICE', inv.grant_memorial_voice)) as a(action, wanted)
    where a.wanted
      and not exists (
        select 1 from public.grants g
        where g.subject_id = inv.subject_id
          and g.grantee_account_id = me
          and g.action = a.action
          and g.revoked_at is null
      );

  insert into public.audit_events (workspace_id, actor_id, action, target_type, target_id, result)
    values (inv.workspace_id, me, 'invitation.accept', 'invitation', inv.id, 'OK');

  perform app._bump_epoch(inv.subject_id, 'invitation.accept');

  return query select inv.id, inv.workspace_id, inv.subject_id, inv.role;
end $$;

revoke all on function app.accept_invitation(text) from public, posthumous_worker;
grant execute on function app.accept_invitation(text) to posthumous_app;

-- Purge subject content records AND scrub residual PII on invitations (invited_email, invite_label).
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

  -- Scrub residual PII on invitations for this subject and revoke any unaccepted invitations.
  update public.invitations
  set invited_email = null,
      invite_label = null,
      revoked_at = coalesce(revoked_at, case when accepted_at is null then now() else null end)
  where subject_id = p_subject_id
    and workspace_id = v_ws;

  return v_deleted;
end $$;

revoke all on function app.purge_subject_records(uuid) from public, posthumous_app;
grant execute on function app.purge_subject_records(uuid) to posthumous_worker;

-- ============================================================================
-- Part D: Restrict direct app.bump_policy_epoch calls to governing roles
-- ============================================================================

create or replace function app.bump_policy_epoch(subj uuid, reason text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ws uuid;
  v_role text := coalesce(nullif(current_setting('role', true), ''), '');
  v_actor uuid := app.current_account_id();
  v_job_ws uuid := app.job_workspace_id();
  v_job_subj uuid := app.job_subject_id();
begin
  select workspace_id into ws from public.subjects where id = subj;
  if ws is null then
    raise exception 'unknown subject';
  end if;

  if v_actor is not null or v_role = 'posthumous_app' then
    if v_actor is null or not app.has_role(ws, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'TRUST_OPERATOR'], subj) then
      raise exception 'not permitted' using errcode = 'insufficient_privilege';
    end if;
  elsif v_job_ws is not null or v_role = 'posthumous_worker' then
    if v_job_ws is null or ws <> v_job_ws or (v_job_subj is not null and subj <> v_job_subj) then
      raise exception 'not permitted' using errcode = 'insufficient_privilege';
    end if;
  end if;

  return app._bump_epoch(subj, reason);
end $$;

revoke all on function app.bump_policy_epoch(uuid, text) from public;
grant execute on function app.bump_policy_epoch(uuid, text) to posthumous_app, posthumous_worker;

-- Bump policy_epoch on all active subjects for this security-relevant RLS tightening (Invariant 3).
do $$
declare s uuid;
begin
  for s in select id from public.subjects where lifecycle_state <> 'DELETED' order by id loop
    perform app._bump_epoch(s, 'migration_0046');
  end loop;
end $$;
