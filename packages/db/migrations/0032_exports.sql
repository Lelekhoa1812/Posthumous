-- 0032 exports: the export half of F08 (BUILD_STATE B08). A subject's ZIP archive is built by a durable job into
-- object storage and downloaded through a short-lived signed URL. Erasure is not part of this migration.
--
-- The exports table already exists from 0005 (with REVOKED and blob_id). This migration aligns it with the spec sketch
-- (object_key, byte_size, sha256, finished_at, failure_code) without recreating it, and tightens RLS: the generic
-- app_member policy from 0006 lets any workspace member read exports, which is too broad for a subject's whole archive.

-- ---------- columns ----------

alter table exports
  add column if not exists bucket text,
  add column if not exists object_key text,
  add column if not exists byte_size bigint check (byte_size is null or byte_size >= 0),
  add column if not exists sha256 text check (sha256 is null or sha256 ~ '^[a-f0-9]{64}$'),
  add column if not exists finished_at timestamptz,
  add column if not exists failure_code text;

-- REVOKED was never written by any code path. Fold any such row into FAILED before the enumeration narrows.
update exports
  set state = 'FAILED', failure_code = 'revoked', finished_at = coalesce(finished_at, now())
  where state = 'REVOKED';

alter table exports drop constraint if exists exports_state_check;
alter table exports add constraint exports_state_check
  check (state in ('REQUESTED', 'BUILDING', 'READY', 'FAILED', 'EXPIRED'));

-- A READY export is a complete, checksummed object with a finite lifetime. A FAILED export says why.
alter table exports add constraint exports_ready_complete check (
  state <> 'READY' or (
    bucket is not null and object_key is not null and byte_size is not null and sha256 is not null
    and expires_at is not null and finished_at is not null
  )
);
alter table exports add constraint exports_failed_has_code check (state <> 'FAILED' or failure_code is not null);

create index if not exists exports_subject_state on exports (subject_id, state, created_at desc);

-- ---------- row-level security ----------

-- Only the seats the spec names may see or request a subject's export. The domain service adds the ABAC `export`
-- decision (SUBJECT or granted EXECUTOR, export consent ACTIVE, lifecycle open) on top of this.
drop policy if exists app_member on exports;

create policy app_select on exports for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));

-- A requester inserts only their own request, and only as REQUESTED with no object attached.
create policy app_insert on exports for insert to posthumous_app
  with check (
    requester_id = app.current_account_id()
    and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
    and state = 'REQUESTED'
    and object_key is null
  );

-- The app role never changes an export after request. The worker role updates state through the generic
-- worker_scope policy from 0006 (workspace and subject of the job only).
revoke update, delete on exports from posthumous_app;
revoke delete on exports from posthumous_worker;
