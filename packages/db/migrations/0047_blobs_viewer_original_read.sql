-- 0047 let a listener read the blob row of an approved original (Wave 17 review R1).
--
-- 0046 limited blobs SELECT to stewards and contributors, which hid the original archive recording from a VIEWER on an
-- ORIGINAL_PLAYBACK turn (the only viewer path that reads blobs). A listener now sees a blob row only when it is the
-- AVAILABLE original of an APPROVED asset that the assets RLS already shows them. Audience and lifecycle rules apply
-- through the subquery. Writes stay steward-only.
--
-- Forward-only and idempotent. Narrowing nothing, widening one read path, so it bumps policy_epoch in the same
-- transaction (Invariant 3) so cached grants are re-evaluated.

drop policy if exists app_select on public.blobs;

create policy app_select on public.blobs for select to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR'])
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
    perform app._bump_epoch(s, 'migration_0047');
  end loop;
end $$;
