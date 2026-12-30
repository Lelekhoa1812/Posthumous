-- 0067 closes two older permission gaps.
--
-- 1. blobs has no subject column, so 0046 and 0049 checked the workspace only: a steward of one memorial could read,
--    and update, the file records (object key, hash, size, type) of every memorial in the workspace. A blob now
--    belongs to the memorials of the rows that point at it.
-- 2. 0006 granted UPDATE on every table, so posthumous_app could rewrite any column of an asset, including the
--    memorial, audience, uploader and original file. The app writes three columns.
--
-- Forward-only and idempotent. Narrowing access, so it bumps policy_epoch in the same transaction (Invariant 3).

create index if not exists assets_original_blob on public.assets (workspace_id, original_blob_id);
create index if not exists uploads_blob on public.uploads (workspace_id, blob_id);
create index if not exists derivatives_blob on public.derivatives (workspace_id, blob_id);

-- True when the caller holds one of the roles either for the whole workspace or for a memorial that uses the blob.
-- Security definer: the referencing tables have their own policies, and this check must not depend on them.
create or replace function app.has_blob_role(ws uuid, blob uuid, roles text[]) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships m
    where m.workspace_id = ws
      and m.account_id = app.current_account_id()
      and m.status = 'ACTIVE'
      and m.role = any(roles)
      and (
        m.subject_id is null
        or exists (select 1 from assets a where a.workspace_id = ws and a.subject_id = m.subject_id and a.original_blob_id = blob)
        or exists (select 1 from uploads u where u.workspace_id = ws and u.subject_id = m.subject_id and u.blob_id = blob)
        or exists (select 1 from derivatives d where d.workspace_id = ws and d.subject_id = m.subject_id and d.blob_id = blob)
        or exists (select 1 from exports x where x.workspace_id = ws and x.subject_id = m.subject_id and x.blob_id = blob)
        or exists (select 1 from snapshots s where s.workspace_id = ws and s.subject_id = m.subject_id and s.manifest_blob_id = blob)
        or exists (select 1 from biometric_refs r where r.workspace_id = ws and r.subject_id = m.subject_id and r.restricted_blob_id = blob)
      )
  )
$$;

revoke all on function app.has_blob_role(uuid, uuid, text[]) from public;
grant execute on function app.has_blob_role(uuid, uuid, text[]) to posthumous_app, posthumous_worker;

drop policy if exists app_select on public.blobs;
create policy app_select on public.blobs for select to posthumous_app
  using (
    app.has_blob_role(workspace_id, id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'])
    -- Your own upload, before any row points at it: the insert reads it back with RETURNING.
    or (
      blobs.uploader_account_id = app.current_account_id()
      and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR'])
    )
    -- Listeners reach approved originals only, through the assets policy (0047).
    or (
      blobs.state = 'AVAILABLE'
      and exists (
        select 1 from public.assets a
        where a.original_blob_id = blobs.id
          and a.workspace_id = blobs.workspace_id
          and a.state = 'APPROVED'
      )
    )
  );

drop policy if exists app_update on public.blobs;
create policy app_update on public.blobs for update to posthumous_app
  using (app.has_blob_role(workspace_id, id, array['OWNER', 'SUBJECT', 'EXECUTOR']))
  with check (app.has_blob_role(workspace_id, id, array['OWNER', 'SUBJECT', 'EXECUTOR']));

revoke update on public.assets from posthumous_app;
grant update (state, failure_code, content_sha256) on public.assets to posthumous_app;

do $$
declare s uuid;
begin
  for s in select id from public.subjects where lifecycle_state <> 'DELETED' order by id loop
    perform app._bump_epoch(s, 'migration_0067');
  end loop;
end $$;
