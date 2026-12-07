-- 0049 scopes CONTRIBUTOR reads of blobs to the blobs they uploaded (Wave 17 review R7).
--
-- 0046 let every CONTRIBUTOR read every blob row in the workspace (object key, sha256, size, mime). Blob bytes are
-- only served through asset routes, so the exposure was metadata, but a contributor has no reason to see another
-- contributor's blob rows. This migration adds the uploader to the blob row and narrows the CONTRIBUTOR branch of
-- the SELECT policy to `uploader_account_id = current account`.
--
-- The uploader must be on the row, not in assets: the story insert writes the blob with RETURNING before the asset
-- exists, and RETURNING must pass the SELECT policy. Writers set the column from the acting account (packages/memory).
-- Existing rows are backfilled from the asset or upload that references them; a blob with no referencing row stays null
-- and is then visible only to stewards and to the viewer original-read path from 0047.
--
-- Forward-only and idempotent. Narrowing a read path, so it bumps policy_epoch in the same transaction (Invariant 3).

alter table public.blobs add column if not exists uploader_account_id uuid references public.accounts(id);

update public.blobs b
   set uploader_account_id = coalesce(
     (select a.uploader_id from public.assets a where a.original_blob_id = b.id order by a.created_at asc limit 1),
     (select u.created_by from public.uploads u where u.blob_id = b.id order by u.created_at asc limit 1)
   )
 where b.uploader_account_id is null;

create index if not exists blobs_uploader on public.blobs (workspace_id, uploader_account_id);

drop policy if exists app_select on public.blobs;

create policy app_select on public.blobs for select to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'])
    or (
      app.has_role(workspace_id, array['CONTRIBUTOR'])
      and blobs.uploader_account_id = app.current_account_id()
    )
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

do $$
declare s uuid;
begin
  for s in select id from public.subjects where lifecycle_state <> 'DELETED' order by id loop
    perform app._bump_epoch(s, 'migration_0049');
  end loop;
end $$;
