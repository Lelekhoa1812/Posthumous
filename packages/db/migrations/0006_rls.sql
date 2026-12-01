-- 0006 row-level security (defense in depth beneath the domain-service ABAC checks).
--
-- posthumous_app:    workspace isolation everywhere; on evidence/content tables viewers additionally need a live
--                    audience membership and APPROVED review state. Fine-grained ABAC stays in domain services.
-- posthumous_worker: rows of the job's workspace (and subject, when the job is subject-scoped) only.

grant select, insert, update, delete on all tables in schema public to posthumous_app, posthumous_worker;
revoke all on public.schema_migrations from posthumous_app, posthumous_worker;
grant execute on all functions in schema app to posthumous_app, posthumous_worker;

do $$
declare t text;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'schema_migrations'
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;

  -- Worker policy on every workspace-scoped table.
  for t in
    select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'workspace_id' and table_name <> 'schema_migrations'
  loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'subject_id') then
      execute format($p$create policy worker_scope on public.%I to posthumous_worker
        using (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id is null or subject_id = app.job_subject_id()))
        with check (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id is null or subject_id = app.job_subject_id()))$p$, t);
    else
      execute format($p$create policy worker_scope on public.%I to posthumous_worker
        using (workspace_id = app.job_workspace_id()) with check (workspace_id = app.job_workspace_id())$p$, t);
    end if;
  end loop;
end $$;

-- Workers read global configuration tables.
create policy worker_read on embedding_models for select to posthumous_worker using (true);
create policy worker_read on feature_flags for select to posthumous_worker using (true);
create policy worker_accounts on accounts for select to posthumous_worker using (true);

-- ---------- posthumous_app ----------
create policy app_select on workspaces for select to posthumous_app using (app.is_member(id));
create policy app_update on workspaces for update to posthumous_app
  using (app.has_role(id, array['OWNER'])) with check (app.has_role(id, array['OWNER']));

create or replace function app.shares_workspace(other uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from memberships a join memberships b on a.workspace_id = b.workspace_id
    where a.account_id = app.current_account_id() and b.account_id = other and a.status = 'ACTIVE' and b.status = 'ACTIVE')
$$;
create policy app_select on accounts for select to posthumous_app using (id = app.current_account_id() or app.shares_workspace(id));
create policy app_update on accounts for update to posthumous_app using (id = app.current_account_id()) with check (id = app.current_account_id());

create policy app_select on memberships for select to posthumous_app
  using (account_id = app.current_account_id() or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id));
create policy app_write on memberships for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id) and role not in ('OWNER', 'TRUST_OPERATOR'));
create policy app_update on memberships for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id)) with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id));

-- Subjects and governance tables: workspace members read; writes need a governing role (domain service narrows further).
create policy app_select on subjects for select to posthumous_app using (app.is_member(workspace_id));
create policy app_insert on subjects for insert to posthumous_app with check (app.has_role(workspace_id, array['OWNER']));
create policy app_update on subjects for update to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], id))
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], id));

do $$
declare t text;
begin
  foreach t in array array['audiences', 'audience_members', 'grants', 'consent_state', 'invitations', 'authority_cases',
    'capture_sessions', 'capture_responses', 'review_items', 'workflow_jobs', 'persona_versions', 'snapshots',
    'snapshot_members', 'replicas', 'exports', 'erasure_requests', 'erasure_tasks', 'asset_versions', 'uploads', 'blobs',
    'speaker_clusters', 'biometric_refs', 'claim_evidence', 'claim_edges', 'event_claims', 'entity_aliases', 'deletion_ledger']
  loop
    execute format('create policy app_member on public.%I for all to posthumous_app using (app.is_member(workspace_id)) with check (app.is_member(workspace_id))', t);
  end loop;
end $$;

create policy app_insert on consent_events for insert to posthumous_app
  with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id) and actor_account_id = app.current_account_id());
create policy app_select on consent_events for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));

-- Content tables: audience-aware visibility; viewers see only approved material.
create policy app_select on assets for select to posthumous_app using (
  app.is_member(workspace_id) and (
    uploader_id = app.current_account_id()
    or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
    or (state = 'APPROVED' and app.can_see(workspace_id, subject_id, audience_id))));
create policy app_insert on assets for insert to posthumous_app with check (
  uploader_id = app.current_account_id() and app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'CONTRIBUTOR'], subject_id));
create policy app_update on assets for update to posthumous_app using (
  uploader_id = app.current_account_id() or app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id))
  with check (app.is_member(workspace_id));

create policy app_select on derivatives for select to posthumous_app using (
  app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));
create policy app_write on derivatives for insert to posthumous_app with check (
  app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id));

do $$
declare t text;
begin
  foreach t in array array['segments', 'claims', 'events', 'person_entities', 'relationships']
  loop
    execute format($p$create policy app_select on public.%1$I for select to posthumous_app using (
      app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id)
      or (%2$s and app.can_see(workspace_id, subject_id, audience_id)))$p$,
      t, case when t in ('person_entities') then 'true' when t = 'relationships' then $q$evidence_status = 'APPROVED'$q$ else $q$review_state = 'APPROVED'$q$ end);
    execute format($p$create policy app_write on public.%I for insert to posthumous_app with check (
      app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id))$p$, t);
    execute format($p$create policy app_update on public.%I for update to posthumous_app using (
      app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id))
      with check (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'REVIEWER'], subject_id))$p$, t);
  end loop;
end $$;

create policy app_select on retrieval_units for select to posthumous_app using (
  state = 'ACTIVE' and app.can_see(workspace_id, subject_id, audience_id));
create policy app_select on unit_embeddings for select to posthumous_app using (
  exists (select 1 from retrieval_units u where u.id = unit_id));

-- Sessions/turns: private to the viewer.
create policy app_own on sessions for all to posthumous_app
  using (viewer_id = app.current_account_id() and app.is_member(workspace_id))
  with check (viewer_id = app.current_account_id() and app.is_member(workspace_id));
create policy app_own on turns for all to posthumous_app
  using (exists (select 1 from sessions s where s.id = session_id and s.viewer_id = app.current_account_id()))
  with check (exists (select 1 from sessions s where s.id = session_id and s.viewer_id = app.current_account_id()));

create policy app_insert on audit_events for insert to posthumous_app with check (workspace_id is null or app.is_member(workspace_id));
create policy app_select on audit_events for select to posthumous_app using (app.has_role(workspace_id, array['OWNER', 'TRUST_OPERATOR']));
create policy app_insert on outbox for insert to posthumous_app with check (workspace_id is null or app.is_member(workspace_id));
create policy app_own on idempotency_keys for all to posthumous_app
  using (actor_id = app.current_account_id()) with check (actor_id = app.current_account_id());
create policy app_read on feature_flags for select to posthumous_app using (true);
create policy app_read on embedding_models for select to posthumous_app using (true);
create policy app_insert on model_runs for insert to posthumous_app with check (workspace_id is null or app.is_member(workspace_id));
create policy app_own on quota_ledger for all to posthumous_app
  using (account_id = app.current_account_id()) with check (account_id = app.current_account_id());
create policy app_select on eval_runs for select to posthumous_app using (workspace_id is null or app.is_member(workspace_id));
create policy app_insert on misuse_reports for insert to posthumous_app with check (reporter_id = app.current_account_id());

-- ---------- bootstrap functions (bounded definer operations) ----------

-- Resolve or create the account row for a verified OIDC identity. Called only after server-side session verification.
create or replace function app.upsert_account(p_issuer text, p_sub text, p_email text, p_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare aid uuid;
begin
  insert into accounts (oidc_issuer, oidc_sub, email, display_name) values (p_issuer, p_sub, p_email, p_name)
  on conflict (oidc_issuer, oidc_sub) do update set email = excluded.email,
    display_name = coalesce(accounts.display_name, excluded.display_name)
  returning id into aid;
  return aid;
end $$;

create or replace function app.create_workspace(p_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid; me uuid := app.current_account_id();
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  insert into workspaces (name) values (p_name) returning id into ws;
  insert into memberships (workspace_id, account_id, role, granted_by) values (ws, me, 'OWNER', me);
  insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result)
    values (ws, me, 'workspace.create', 'workspace', ws, 'OK');
  return ws;
end $$;

-- Single-use invitation acceptance; the invitee is not yet a member, so this cannot run under member RLS.
create or replace function app.accept_invitation(p_token_sha256 text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare inv invitations%rowtype; me uuid := app.current_account_id(); mid uuid;
begin
  if me is null then raise exception 'no verified account' using errcode = 'insufficient_privilege'; end if;
  select * into inv from invitations where token_sha256 = p_token_sha256 for update;
  if not found or inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at <= now() then
    raise exception 'invitation not valid' using errcode = 'invalid_parameter_value';
  end if;
  update invitations set accepted_by = me, accepted_at = now() where id = inv.id;
  insert into memberships (workspace_id, account_id, subject_id, role, granted_by)
    values (inv.workspace_id, me, inv.subject_id, inv.role, inv.created_by)
    on conflict do nothing returning id into mid;
  if inv.audience_id is not null then
    insert into audience_members (audience_id, workspace_id, account_id) values (inv.audience_id, inv.workspace_id, me)
      on conflict (audience_id, account_id) do update set revoked_at = null, valid_from = now();
  end if;
  insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result)
    values (inv.workspace_id, me, 'invitation.accept', 'invitation', inv.id, 'OK');
  perform app.bump_policy_epoch(inv.subject_id, 'invitation.accept');
  return inv.workspace_id;
end $$;

revoke execute on function app.upsert_account(text, text, text, text) from public;
revoke execute on function app.bump_policy_epoch(uuid, text) from public;
grant execute on function app.upsert_account(text, text, text, text) to posthumous_app;
grant execute on function app.create_workspace(text) to posthumous_app;
grant execute on function app.accept_invitation(text) to posthumous_app;
grant execute on function app.bump_policy_epoch(uuid, text) to posthumous_app, posthumous_worker;
grant execute on function app.shares_workspace(uuid) to posthumous_app;
