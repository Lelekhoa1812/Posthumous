-- 0065 misuse reports: members file a concern about one memorial; stewards list and close them.
-- Until now misuse_reports had only an insert policy (reporter-only, no membership or subject check), so
-- nothing could read or close a report. This adds the subject link, membership-scoped insert, steward
-- select, and a column-level update that can only touch the closing fields.
-- Forward-only and idempotent where possible. Never edit 0005 or 0006.

-- 1. Closing fields. Existing rows keep null (they were never triaged).
alter table misuse_reports add column if not exists resolved_at timestamptz;
alter table misuse_reports add column if not exists resolved_by uuid references accounts(id);

-- 2. A report must name a memorial that exists in the same workspace. Null legacy rows stay valid under MATCH SIMPLE.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'misuse_reports_subject_fk') then
    alter table misuse_reports
      add constraint misuse_reports_subject_fk foreign key (workspace_id, subject_id) references subjects(workspace_id, id);
  end if;
end $$;

-- 3. Open-report lookups for the per-account cap.
create index if not exists misuse_reports_reporter_open on misuse_reports (reporter_id, created_at) where state = 'OPEN';
create index if not exists misuse_reports_subject_state on misuse_reports (workspace_id, subject_id, state);

-- 4. Policies. Any active member of the memorial (viewers included) may file, always as themselves, always OPEN.
drop policy if exists app_insert on misuse_reports;
create policy app_insert on misuse_reports for insert to posthumous_app
  with check (
    reporter_id = app.current_account_id()
    and state = 'OPEN'
    and workspace_id is not null
    and subject_id is not null
    and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER', 'CONTRIBUTOR', 'VIEWER', 'TRUST_OPERATOR'], subject_id)
  );

-- Reporters can read their own report (needed for RETURNING); stewards read every report on their memorials.
drop policy if exists app_select on misuse_reports;
create policy app_select on misuse_reports for select to posthumous_app
  using (
    reporter_id = app.current_account_id()
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id)
  );

-- Stewards may close a report. The row keeps its identity; only state and the closing fields change.
drop policy if exists app_update on misuse_reports;
create policy app_update on misuse_reports for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

-- 5. Column privileges: the app role may not rewrite a report's category, note, or reporter, and may not delete.
revoke update, delete on misuse_reports from posthumous_app;
grant update (state, resolved_at, resolved_by) on misuse_reports to posthumous_app;
