-- Heir attestation before a deceased person's cloned voice can be activated (mission X2, user decision 2026-12-03).
-- The keeper attests they are, or act for, the legal heir or estate, and names their relationship. Other heirs or the
-- estate may withdraw the voice. No documents are uploaded and no free text is stored.

-- ---------- heir attestations ----------

create table voice_heir_attestations (
  id uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  subject_id uuid not null,
  attested_by uuid not null references accounts(id),
  relationship text not null check (relationship in (
    'spouse_or_partner', 'child', 'parent', 'sibling', 'grandchild', 'executor_or_administrator', 'other_heir_with_authority'
  )),
  statement_version text not null check (statement_version ~ '^[a-z0-9-]{1,64}$'),
  attested_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references accounts(id),
  revoke_reason text check (revoke_reason in ('other_heir_objects', 'not_legal_heir', 'estate_disputed', 'recorded_in_error')),
  foreign key (workspace_id, subject_id) references subjects(workspace_id, id),
  check (
    (revoked_at is null and revoked_by is null and revoke_reason is null)
    or (revoked_at is not null and revoked_by is not null and revoke_reason is not null)
  )
);
create index voice_heir_attestations_subject on voice_heir_attestations (subject_id, attested_at);
create index voice_heir_attestations_current on voice_heir_attestations (subject_id) where revoked_at is null;

-- Rows are evidence: never deleted, and once revoked they are final. Only the revocation columns may change.
create or replace function app.voice_heir_attestation_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'heir attestations are kept, not deleted' using errcode = 'check_violation';
  end if;
  if old.revoked_at is not null then
    raise exception 'a withdrawn heir attestation is final' using errcode = 'check_violation';
  end if;
  if (new.id, new.workspace_id, new.subject_id, new.attested_by, new.relationship, new.statement_version, new.attested_at)
     is distinct from (old.id, old.workspace_id, old.subject_id, old.attested_by, old.relationship, old.statement_version, old.attested_at) then
    raise exception 'heir attestation fields are fixed once recorded' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function app.voice_heir_attestation_guard() from public;
create trigger voice_heir_attestation_guard before update or delete on voice_heir_attestations
  for each row execute function app.voice_heir_attestation_guard();

-- ---------- grants and row-level security ----------

grant select, insert, update on voice_heir_attestations to posthumous_app;
grant select on voice_heir_attestations to posthumous_worker;

alter table voice_heir_attestations enable row level security;
alter table voice_heir_attestations force row level security;

-- Stewards of the subject (owner, subject, executor) and trust operators read the attestations.
create policy app_select on voice_heir_attestations for select to posthumous_app
  using (app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR', 'TRUST_OPERATOR'], subject_id));
-- Only the keeper seats (owner, subject) record an attestation, as themselves.
create policy app_insert on voice_heir_attestations for insert to posthumous_app
  with check (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT'], subject_id)
    and attested_by = app.current_account_id()
    and revoked_at is null
  );
-- Another heir withdraws: the revoker must not be the account that attested (ADR 0007 amendment, mission X2).
create policy app_revoke on voice_heir_attestations for update to posthumous_app
  using (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
    and attested_by <> app.current_account_id()
  )
  with check (
    app.has_role(workspace_id, array['OWNER', 'SUBJECT', 'EXECUTOR'], subject_id)
    and attested_by <> app.current_account_id()
    and revoked_by = app.current_account_id()
  );
create policy worker_scope on voice_heir_attestations to posthumous_worker
  using (workspace_id = app.job_workspace_id() and (app.job_subject_id() is null or subject_id = app.job_subject_id()));
