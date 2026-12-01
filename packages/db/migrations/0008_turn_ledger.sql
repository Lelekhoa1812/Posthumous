-- 0008 durable turn ledger (Prophet runtime port, docs/research/prophet-runtime-port.md §5).
-- A finished step is never re-executed; a stale worker (lost fence) commits nothing; clients read a per-session cursor.

alter table turns
  add column request_sha256 text,
  add column fence bigint not null default 0,
  add column cancel_requested boolean not null default false;

alter table sessions add column event_seq bigint not null default 0;

-- Replay ledger: one row per pipeline step of a turn. First 'done' output wins; replay returns it without a model call.
create table turn_steps (
  turn_id uuid not null references turns(id),
  step_idx int not null,
  workspace_id uuid not null,
  task text not null,
  status text not null check (status in ('STARTED', 'DONE', 'FAILED', 'OUTCOME_UNKNOWN')),
  idempotent boolean not null default true,
  config_sha256 text not null,
  input_manifest_sha256 text,
  output_json jsonb,
  model_run_id uuid references model_runs(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (turn_id, step_idx)
);

create table session_events (
  session_id uuid not null references sessions(id),
  seq bigint not null,
  workspace_id uuid not null,
  turn_id uuid references turns(id),
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  policy_epoch bigint not null,
  generation_id int not null,
  occurred_at timestamptz not null default now(),
  primary key (session_id, seq)
);
create index session_events_turn on session_events (turn_id, seq);

alter table model_runs add column turn_id uuid references turns(id), add column step_idx int;

-- Allocate the next per-session event seq inside the caller's transaction.
create or replace function app.next_session_seq(p_session uuid) returns bigint
language sql volatile as $$
  update sessions set event_seq = event_seq + 1 where id = p_session returning event_seq
$$;

grant select, insert, update on turn_steps, session_events to posthumous_app, posthumous_worker;
grant execute on function app.next_session_seq(uuid) to posthumous_app, posthumous_worker;

alter table turn_steps enable row level security;
alter table turn_steps force row level security;
alter table session_events enable row level security;
alter table session_events force row level security;

create policy worker_scope on turn_steps to posthumous_worker
  using (workspace_id = app.job_workspace_id()) with check (workspace_id = app.job_workspace_id());
create policy worker_scope on session_events to posthumous_worker
  using (workspace_id = app.job_workspace_id()) with check (workspace_id = app.job_workspace_id());

create policy app_own on turn_steps for all to posthumous_app
  using (exists (select 1 from turns t join sessions s on s.id = t.session_id
                 where t.id = turn_id and s.viewer_id = app.current_account_id()))
  with check (exists (select 1 from turns t join sessions s on s.id = t.session_id
                      where t.id = turn_id and s.viewer_id = app.current_account_id()));
create policy app_own on session_events for all to posthumous_app
  using (exists (select 1 from sessions s where s.id = session_id and s.viewer_id = app.current_account_id()))
  with check (exists (select 1 from sessions s where s.id = session_id and s.viewer_id = app.current_account_id()));
