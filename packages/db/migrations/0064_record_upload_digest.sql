-- 0064 lets the account that opened an upload record the server-computed checksum and size on that
-- upload's PENDING blob, so /uploads/[id]/complete works for a contributor without a blob update policy.
-- Only sha256 and size_bytes change. Moving the blob to QUARANTINED stays with the ingest job.

create function app.record_upload_digest(upload uuid, digest text, bytes bigint)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if digest is null or digest !~ '^[0-9a-f]{64}$' or bytes is null or bytes < 1 then
    return false;
  end if;
  update blobs b
  set sha256 = digest, size_bytes = bytes
  from uploads u
  where u.id = upload
    and u.created_by = app.current_account_id()
    and u.state = 'OPEN'
    and app.has_role(u.workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], u.subject_id)
    and b.id = u.blob_id
    and b.workspace_id = u.workspace_id
    and b.state = 'PENDING';
  return found;
end $$;

revoke all on function app.record_upload_digest(uuid, text, bigint) from public;
grant execute on function app.record_upload_digest(uuid, text, bigint) to posthumous_app;
