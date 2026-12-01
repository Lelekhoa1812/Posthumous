-- 0017 A contributor may file a typed story.
-- Asset insert already allows CONTRIBUTOR. The text extract and the segments did not.
-- Review updates stay with the owner, the subject, the executor and the reviewer.

drop policy if exists app_write on derivatives;
create policy app_write on derivatives for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR'], subject_id));

drop policy if exists app_write on segments;
create policy app_write on segments for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR'], subject_id));
