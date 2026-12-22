# Enterprise Operations Runbooks

Operational procedures for staging and production deployments of Posthumous. Every command, route, environment variable, database function, and recovery sequence below mirrors the deployed codebase.

## Scope & Guardrails

- **Invariants**: Follow all eight invariants in [`AGENTS.md`](../../AGENTS.md) during incident response.
  - **Invariant 1 (Connections)**: Never use `withOwner` from request or worker code. Owner credentials (`NEON_POSTGRES_URL_DIRECT` / `NEON_POSTGRES_URL`) are strictly for migrations, seeds, and read-only/maintenance operator scripts.
  - **Invariant 2 (Migrations)**: Never edit an applied SQL migration; every schema change is a new forward-only file.
  - **Invariant 3 (Policy epoch)**: Every security-relevant state change bumps `policy_epoch` in the same database transaction.
  - **Invariant 6 (Synthetic media)**: `synthetic_avatar` stays `false` (ADR 0005). `synthetic_voice` follows ADR 0007 (terms confirmation, provenance headers and container tags on every playback, no arbitrary-text TTS endpoint).
  - **Invariant 7 (No content leakage)**: Never place subject content, prompts, transcripts, email addresses, one-time codes, or API keys in logs, Mongo telemetry, Redis, or incident tickets.
- **Test vs Production**: Integration tests and evaluations run exclusively against the Neon `test` branch (`NEON_POSTGRES_URL_TEST`), never `production`.
- **Store isolation**: Verify `STORE_SCOPE` (`production` vs `preview`) matches `VERCEL_ENV` before modifying environment variables or storage objects. See [`docs/ops/preview-isolation.md`](./preview-isolation.md).
- **Related references**: [`docs/ops/slo.md`](./slo.md), [`docs/security/threat-model.md`](../security/threat-model.md), [`apps/web/vercel.ts`](../../apps/web/vercel.ts), [`config/limits.yaml`](../../config/limits.yaml).

---

## RB-1: Forward-only Neon Postgres Migrations & PITR Restore Proof (`B08`/`B09`)

### Architecture

- Runner: [`packages/db/src/migrate.ts`](../../packages/db/src/migrate.ts).
- Files live in `packages/db/migrations/NNNN_name.sql` and run in lexical order, each inside its own transaction (`BEGIN` / `COMMIT`, automatic `ROLLBACK` on error).
- The runner acquires a session-level advisory lock (`pg_advisory_lock(7300451202)`) on the **direct, non-pooled** Neon endpoint (`NEON_POSTGRES_URL_DIRECT`, falling back to `NEON_POSTGRES_URL` with `-pooler` stripped and `sslmode=verify-full`).
- **Why direct endpoint**: Through PgBouncer transaction pooling, a crashed migration would strand a session-level advisory lock on a pooled backend.
- **Endpoint safety guard**: If `NEON_POSTGRES_URL_DIRECT` and `NEON_POSTGRES_URL` resolve to different Neon endpoints, the runner aborts immediately so a `test`-branch run can never fall through to `production`.
- **Why applied migrations are never edited (Invariant 2)**: `public.schema_migrations` stores `(name, sha256, applied_at)`. Any modification to an already-applied file fails with `migration <name> changed after it was applied` rather than silently diverging environments.

### Safe Migration Workflow

1. **Dry-run and apply on the Neon `test` branch first**:
   ```bash
   set -a && source .env && set +a
   NEON_POSTGRES_URL="$NEON_POSTGRES_URL_TEST" NEON_POSTGRES_URL_DIRECT="" pnpm db:status
   NEON_POSTGRES_URL="$NEON_POSTGRES_URL_TEST" NEON_POSTGRES_URL_DIRECT="" pnpm db:migrate
   pnpm test:integration
   ```
2. **Inspect pending migrations on `production`** (requires explicit owner approval before applying):
   ```bash
   set -a && source .env && set +a
   pnpm db:status
   ```
3. **Apply to `production`**:
   ```bash
   pnpm db:migrate
   ```
   - Each migration prints `applied NNNN_name.sql`.
   - If a migration fails, its transaction rolls back automatically and the runner exits non-zero; fix forward with corrected SQL only for the unapplied file (never edit already-applied files).
4. **Verify readiness** via RB-6 smoke check (`postgres.ok === true` on `GET /api/ready`).

### Branch-Based PITR Restore Drill (`B08`/`B09`, Threat T15)

Neon branches support non-destructive Point-in-Time Recovery (PITR) verification without touching production traffic.

1. **Capture baseline metadata** (non-content counts only — never print secrets or subject content):
   - Record target UTC restore timestamp `T_restore` (ISO-8601), latest row in `public.schema_migrations`, and non-content counts (`subjects`, `deletion_ledger`, `audit_events`).
2. **Create an isolated PITR drill branch** from `production`:
   ```bash
   neon branches create \
     --name "pitr-drill-$(date -u +%Y%m%d)" \
     --parent production \
     --point-in-time "<ISO-8601-UTC>"
   ```
   *(If `NEON_API_KEY` is not provisioned locally, create the branch in the Neon Console under **Branches → Create branch → Time & date**.)*
3. **Bind the drill connection string** into an ephemeral shell variable (never echo it) and run metadata-only integrity checks:
   - **Migration head**: `SELECT name, applied_at FROM public.schema_migrations ORDER BY name DESC LIMIT 5;`
   - **Epoch & audit chain integrity**: verify `subjects.policy_epoch >= 1`, `workspaces.policy_epoch >= 1`, and confirm `audit_events` per-workspace SHA-256 hash chain has no breaks.
   - **Forced RLS check**: confirm every public tenant table has `relrowsecurity = true` and `relforcerowsecurity = true`, and that `posthumous_app` and `posthumous_worker` have `rolbypassrls = false`:
     ```sql
     SELECT relname, relrowsecurity, relforcerowsecurity
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND (NOT relrowsecurity OR NOT relforcerowsecurity)
     ORDER BY relname;

     SELECT rolname, rolbypassrls
     FROM pg_roles
     WHERE rolname IN ('posthumous_app', 'posthumous_worker');
     ```
   - **Threat T15 (Erasure non-resurrection check)**: compare `public.deletion_ledger` from current production against the restored branch. In a **real** PITR recovery, any subject erased after `T_restore` MUST have its `deletion_ledger` entry replayed (re-purging voice replicas, S3 objects, and Postgres records via `runErasureDag` / `app.purge_subject_records`) **before** promoting the branch to serve traffic.
4. **Destroy the drill branch** immediately once verified:
   ```bash
   neon branches delete "pitr-drill-$(date -u +%Y%m%d)"
   ```
5. **Record the restore proof**: Append a metadata-only entry (date, branch name, target `T_restore`, measured RTO/RPO, migration head, RLS verification result, T15 replay confirmation) to `BUILD_STATE.md` or `docs/ops/`.

---

## RB-2: Model Provider Degradation & Key Retirement

### Role Plans & Hedging

All model calls pass through `@posthumous/router` with zero tools and strict output schemas (Invariant 5). Role plans are defined in [`packages/router/src/roles.ts`](../../packages/router/src/roles.ts) (ADR 0006):

| Role | Pipeline Tasks | Thinking | Hedge | Ordered Provider Legs |
|---|---|---|---|---|
| `answer_plan` | `answer_planning` | `false` | `1000 ms` | 1. `gemini` (`gemini-3.5-flash-lite`, `reasoningEffort: "minimal"`) → 2. `nim` (`nemotron-3.5-lightning-30b-a3b`, `nemotron-3.5-bolt-e4b`, `nemotron-3.5-super-vl-120b-a12b`) → 3. `openrouter` free (unhedged fallback) |
| `answer_verify` | `claim_verification`, `answer_relevance`, `turn_triage` | `false` | `700 ms` | 1. `gemini` (`gemini-3.5-flash-lite`, `reasoningEffort: "minimal"`) → 2. `nim` (`nemotron-3.5-super-vl-120b-a12b`, `nemotron-3.5-lightning-30b-a3b`, `poolside/laguna-xs-2.1`) |
| `answer_style` | `style_composition` | `false` | None | 1. `gemini` (`gemini-3.5-flash`, `gemini-3.5-flash-lite`, `reasoningEffort: "minimal"`) → 2. `nim` (`nemotron-3.5-super-vl-120b-a12b`) |
| `slm` | `claim_extraction`, `title` | `false` | None | 1. `nim` → 2. `openrouter` free → 3. `gemini` (`gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`) |
| `llm` | Long reasoning | `true` | None | 1. `nim` → 2. `openrouter` free → 3. `gemini` (`gemini-3.5-flash`, `gemini-3.5-flash-lite`) |

*`answer_style` is intentionally unhedged because NIM style candidates fail drift verification more often than Gemini.*

### 401/403 Key Retirement Schedule

Defined in [`packages/router/src/constants.ts`](../../packages/router/src/constants.ts) and [`packages/router/src/classify.ts`](../../packages/router/src/classify.ts):

- **Trigger**: HTTP `401`, HTTP `403`, or HTTP `400` matching `BAD_KEY` (`valid api key`, `api_key_invalid`, `API_KEY_INVALID`).
- **Progressive retirement (`RETIRE_STEPS_S`)**:
  - Strike 1: **600 s** (10 min)
  - Strike 2: **1,800 s** (30 min)
  - Strike 3+: **3,600 s** (60 min cap)
  - Capping at 1 hour ensures transient provider-wide auth failures recover automatically without manual Redis flushes, while a permanently dead key costs at most one failed probe per hour.
- **Strike TTL (`RETIRE_STRIKE_TTL_S`)**: **172,800 s (48 hours)** without refusal.
- **Fingerprinting (Threat T8)**: Upstash Redis keys (`rt:{namespace}:...`) and Mongo `model_runs` telemetry store only a **12-hex SHA-256 fingerprint** of the key — never raw key material.
- **Rate-limit / error cooldowns**: `429` billing → `3,600 s`; `429` daily quota → until UTC midnight (cap `86,400 s`); `429` short-term → header reset / `Retry-After` (cap `120 s`, default `30 s`); `402` → `120 s`; `408`/`425` → `30 s`; `503`/`404`/`410` → model demoted for `120 s`.

### Zero-Downtime Key Rotation in Vercel

Pool variables: `GEMINI_API_KEY`, `GEMINI_API_KEY_1`…`6`, `NVIDIA_NIM_API_KEY_1`…`6`, `OPEN_ROUTER_API_KEY_1`…`6`.

1. Generate the replacement key in the upstream provider console.
2. Add or replace the key slot in Vercel (**Project Settings → Environment Variables**) for the exact target (`Production` or `Preview`).
   - For non-interactive `preview`-only updates without a Git branch, use the Vercel REST API (`POST /v10/projects/{id}/env` with `target: ["preview"]`) as documented in [`docs/ops/preview-isolation.md`](./preview-isolation.md). Never print the key value to stdout or logs.
3. Trigger a redeploy (or push to `main` for production). Because the router tracks strikes by SHA-256 fingerprint, the new key enters the pool immediately with **0 strikes** while in-flight functions drain.
4. Validate provider reachability locally (never prints keys) and smoke-test the deployment:
   ```bash
   set -a && source .env && set +a
   pnpm probe:providers
   node scripts/ops/smoke.mjs --base https://<deployment-host>
   ```
5. Revoke the superseded key at the upstream provider once the new deployment serves 100% of traffic.

### Diagnosing `plan` Timeout vs `relevance` Abstain Spikes

1. **Pull metadata-only SLO metrics** (see [`docs/ops/slo.md`](./slo.md)):
   ```bash
   set -a && source .env && set +a
   pnpm --filter @posthumous/evaluation latency -- --days 7 --out reports/ops-latency.md
   ```
   Check whether the regression is a `FAILED`/`OUTCOME_UNKNOWN` ceiling breach (> 1 % / > 0.1 %), a server p95 latency breach (> 8 s), or an abstain-rate shift (> 15 percentage points week-on-week).
2. **Isolate `429` rate limits vs raw latency with `EVAL_HTTP_STATS=1`** (`packages/evaluation/src/eval/adapter-live.ts`):
   ```bash
   set -a && source .env && set +a
   EVAL_HTTP_STATS=1 pnpm eval -- --suite conversation
   ```
   At exit, the runner logs a host-level status tally (e.g. `http-stats {"generativelanguage.googleapis.com 200": 42, "generativelanguage.googleapis.com 429": 8}`) with **zero URLs, keys, or bodies**.
   - **High `429` / `503` counts on `plan`**: Provider quota exhaustion. Verify Redis connectivity (`/api/ready` → `redis.ok`) and add or rotate healthy keys in the affected provider pool.
   - **High `200` counts with `AbortError` / `TimeoutError` on `plan`**: Upstream latency regression. Verify whether the `answer_plan` 1,000 ms hedge leg (`nim`) is healthy or retired.
   - **Spike in `relevance` abstains**:
     - First check `answer_verify` (`hedgeMs: 700`) leg errors (`401`/`403`/`429`/timeouts). When verification cannot complete, the pipeline fails closed to abstain (Invariant 4: unknown history stays unknown).
     - Run cassette mode (`pnpm eval -- --suite conversation --mode cassette`) to separate a code/retrieval regression (e.g. `retrieval_units` or snapshot indexing) from live provider drift.

---

## RB-3: Voice Replica Emergency Kill-Switch & Reconciler Recovery

### Immediate Kill-Switch (`suspendVoice`)

- **Endpoint**: `POST /api/v1/voice/replicas/[replicaId]/suspend` → `suspendVoice` ([`packages/services/src/voice.ts`](../../packages/services/src/voice.ts)).
- **No step-up delay**: Intentionally omits email OTP step-up so any authorised keeper, steward, or `TRUST_OPERATOR` (ABAC `suspend_replica`) can silence a voice replica immediately.
- **Effect**: Transitions replica `ACTIVE → SUSPENDED`, bumps `policy_epoch` in the same transaction, and writes `voice.replica_suspend` to `audit_events`. Active playback stops on the next turn/epoch check.
- **Permanent deletion**: `deleteVoice` requires a fresh email step-up grant (`assertStepUpFresh`), commits `DELETING` + `policy_epoch` bump + `voice.replica_delete` audit event first, and then calls the external speech provider outside the database transaction.

### Heir Withdrawal (`revokeHeirAttestation`)

- **Endpoint**: `POST /api/v1/memorials/[subjectId]/voice/heir/revoke` → `revokeHeirAttestation` ([`packages/services/src/voice.ts`](../../packages/services/src/voice.ts), rules in [`packages/services/src/voice-heir.ts`](../../packages/services/src/voice-heir.ts)).
- **Requirements**: Fresh email step-up grant (`assertStepUpFresh`), caller must hold an `OWNER`, `SUBJECT`, or `EXECUTOR` seat (`TRUST_OPERATOR` cannot withdraw a family's voice), and caller must **not** be one of the people who signed the active attestation (`heir_revoke_requires_other_heir`, ADR 0007 amendment).
- **Effect (single transaction)**: Marks all active `voice_heir_attestations` rows revoked (`revoked_at = now()`, preserved as evidence), suspends every `ACTIVE` voice replica for the subject, bumps `policy_epoch` (`voice.heir_revoked`), and logs `voice.heir_revoked`.

### Stuck Build / Deletion Reconciler (`voice-reconcile`)

- **Schedule** ([`apps/web/vercel.ts`](../../apps/web/vercel.ts)): Every 15 minutes (`*/15 * * * *`, `jitter: 15`) → `POST /api/internal/voice-reconcile` (`maxDuration: 60`, `PER_RUN = 5`, Bearer `$CRON_SECRET`).
- **Logic** ([`packages/services/src/voice-reconcile.ts`](../../packages/services/src/voice-reconcile.ts)): Queries `app.stale_voice_replicas(...)`:
  - **Stuck builds** (`PROVISIONING` or `VALIDATING` older than `BUILD_STALE_MS = 20 min`): Deletes any partial provider voice (by `opaque_provider_ref` or Fish label sweep `replicaLabelPrefix(id)`) and marks the replica `FAILED` (`failure_code = 'build_interrupted'`). If provider deletion fails while a saved reference exists, transitions `FAILED → DELETING` so the deletion loop retries; if no reference exists and the sweep fails, increments `held`.
  - **Stuck deletions** (`DELETING` older than `DELETE_STALE_MS = 2 min`): Removes the voice at the provider and transitions `DELETING → DELETED` with `opaque_provider_ref = null`.
- **Manual operator run** (never echo `$CRON_SECRET`):
  ```bash
  curl -sS -X POST \
    -H "Authorization: Bearer ${CRON_SECRET}" \
    "https://<deployment-host>/api/internal/voice-reconcile"
  ```
  - Response returns metadata counts only: `{"interrupted":0,"purged":0,"orphansRemoved":0,"held":0}`.
  - Repeated `held > 0` indicates speech provider outage, invalid `FISH_AUDIO_API_KEY_*` / ElevenLabs credentials, or Redis (`vx:{namespace}:...`) errors. Remember Fish Audio slot `9` is reserved for Preview only ([`docs/ops/preview-isolation.md`](./preview-isolation.md)).

### Fish Audio Live WebSocket (`FISH_AUDIO_LIVE_WS`, off by default)

- [`packages/voice/src/tts.ts`](../../packages/voice/src/tts.ts) streams over HTTP PCM. The Live WebSocket is tried only when `FISH_AUDIO_LIVE_WS=1`.
- Why it is off: on 2026-12-22 the socket sent no audio on the live service, so each uncached clip waited 30 s before HTTP answered in 567 ms. Fish documents MessagePack frames in both directions; `fish-ws.ts` sends JSON and reads binary frames as raw PCM.
- When it is on, a socket that stays silent for 3 s falls back to HTTP for that clip.
- Before turning it on: port `fish-ws.ts` to MessagePack and check it against the live service (`pnpm probe:fish-paid`).

### ADR 0007 Provenance & Flag Verification

1. Confirm server-side flags in [`config/limits.yaml`](../../config/limits.yaml): `synthetic_avatar: false` (ADR 0005 / Invariant 6) and `synthetic_voice: true`.
2. Verify no arbitrary-text synthesis endpoint exists; preview route (`GET /api/v1/voice/replicas/[replicaId]/preview`) only speaks fixed catalogue lines (`?line=greeting&lang=en`), and talk playback only speaks verified committed turns.
3. Verify every synthesised response carries provenance headers and container tags ([`packages/voice/src/provenance.ts`](../../packages/voice/src/provenance.ts)):
   - **HTTP headers**: `x-ai-generated: true`, `x-ai-disclosure: AI_REPRESENTATION`, `x-ai-generator: posthumous-tts/<provider>/<model>`, `x-ai-generated-at: <ISO-8601>`, and `content-credentials` JSON with IPTC `trainedAlgorithmicMedia`.
   - **Container metadata**: WAV `LIST/INFO` (`ICMT = "AI_REPRESENTATION: AI-generated synthetic voice"`, `ISFT = generatorTag`) or MP3 ID3v2.4 (`TXXX:AI_GENERATED = AI_REPRESENTATION`, `TSSE = generatorTag`). Never contains subject names, spoken text, account IDs, or key fingerprints.

---

## RB-4: Export Expiry, Orphan Sweep & Erasure DAG Recovery

### `lease-sweep` Cron (`expireDueExports` + Migration 0040 Orphan Sweep)

- **Schedule** ([`apps/web/vercel.ts`](../../apps/web/vercel.ts)): `lease-sweeper` runs every 15 minutes (`*/15 * * * *`, `jitter: 15`) → `POST /api/internal/lease-sweep` (`maxDuration: 60`, Bearer `$CRON_SECRET`).
- **Two maintenance jobs execute per tick** ([`apps/web/src/app/api/internal/lease-sweep/route.ts`](../../apps/web/src/app/api/internal/lease-sweep/route.ts)):
  1. `sweepLeases()` → `app.sweep_runtime_leases()`: expires stale session leases and closes `PROCESSING` turns older than 20 minutes as `FAILED` with `error_code = 'abandoned'` (migration 0036).
  2. `expireDueExports(25)` ([`packages/services/src/export-expiry.ts`](../../packages/services/src/export-expiry.ts)):
     - **TTL expiry**: Fetches up to 25 expired archives via `app.due_export_objects(25)`, deletes the S3 object **first** (`deleteObjectWithReceipt`), then marks the row expired via `app.mark_export_expired(export_id)`.
     - **Orphan sweep (migration 0040)**: Fetches up to 25 orphaned archive objects via `app.due_orphaned_export_objects(25)` — rows still carrying an `object_key` that are `FAILED`, `READY` behind the subject's `policy_epoch` (`export_stale`), or stuck in `REQUESTED`/`BUILDING` for more than 60 minutes. Deletes the S3 object **first**, then clears `object_key`/`bucket` via `app.clear_orphaned_export_object(export_id)` (setting `READY → EXPIRED` and stale `REQUESTED`/`BUILDING → FAILED` with `failure_code = 'build_timeout'`).
- **Recovery when `lease-sweep` returns HTTP `500`**:
  - Check `GET /api/ready` (`postgres.ok` and `s3.ok`).
  - Re-trigger manually once S3/Postgres recovers; the sweep is fully idempotent because DB pointers are only cleared after S3 deletion succeeds:
    ```bash
    curl -sS -X POST \
      -H "Authorization: Bearer ${CRON_SECRET}" \
      "https://<deployment-host>/api/internal/lease-sweep"
    ```

### Diagnosing a `FAILED` Erasure DAG Stage

- **Implementation**: Migration [`0040_erasure_dag_and_export_orphan_sweep.sql`](../../packages/db/migrations/0040_erasure_dag_and_export_orphan_sweep.sql), [`packages/services/src/erasure.ts`](../../packages/services/src/erasure.ts), [`apps/web/workflows/run-erasure.ts`](../../apps/web/workflows/run-erasure.ts), route `GET`/`POST /api/v1/memorials/[subjectId]/erasure`.
- **Canonical stage order (`ERASURE_TASK_ORDER`)**:
  `voice_replicas` → `storage_objects` → `postgres_records` → `deletion_ledger`.
- **Fail-closed behaviour**: If any stage throws, `app.complete_erasure_task(..., 'FAILED', error_code)` marks both the task and the parent `erasure_requests` row `FAILED`. `app.finalise_erasure_request` is **never** called, so the subject remains safely locked in `DELETION_PENDING`.

1. **Inspect DAG state (metadata only — zero subject content)**:
   - Via steward API: `GET /api/v1/memorials/<subjectId>/erasure`
   - Or via read-only operator query:
     ```sql
     SELECT id, state, error_code, started_at, completed_at
     FROM public.erasure_requests
     WHERE subject_id = '<subject_uuid>'
     ORDER BY created_at DESC LIMIT 5;

     SELECT target_type AS stage, state, attempts, error_code, updated_at, completed_at
     FROM public.erasure_tasks
     WHERE erasure_request_id = '<request_uuid>'
     ORDER BY step_order, id;
     ```
2. **Resolve the failing stage by `error_code`**:
   - `voice_delete_failed` (`voice_replicas`): Verify speech provider credentials and outage status; run `voice-reconcile` (RB-3) to confirm provider deletions succeed.
   - `storage_delete_failed` (`storage_objects`): Verify `GET /api/ready` (`s3.ok === true`) and Neon object storage credentials/endpoint (`AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`).
   - `postgres_purge_failed` (`postgres_records`): Confirm `subjects.lifecycle_state = 'DELETION_PENDING'`. Check Postgres error logs for any new foreign-key reference to `subjects` not yet handled by `app.purge_subject_records`.
   - `upstream_stage_incomplete` or `finalise_failed` (`deletion_ledger`): Confirm all three upstream tasks (`voice_replicas`, `storage_objects`, `postgres_records`) are `COMPLETED` and the subject is still `DELETION_PENDING`.

### Safe Idempotent Retry

Once the root cause is resolved:

1. An authorised steward (`OWNER`, `SUBJECT`, or `EXECUTOR` with a fresh email step-up grant) re-submits `POST /api/v1/memorials/<subjectId>/erasure` with a fresh `Idempotency-Key`.
2. Because the subject is already `DELETION_PENDING` and the prior request is `FAILED` (not `PENDING`/`RUNNING`), `requestSubjectErasure` bumps `policy_epoch`, creates a new `PENDING` erasure request with its four tasks, and invokes `runErasureWorkflow`.
3. Every stage is safe to re-run:
   - Already-`DELETED` replicas are skipped (`state <> 'DELETED'`).
   - Already-deleted S3 objects return idempotent receipts.
   - Already-purged Postgres tables delete zero rows while preserving append-only compliance tables (`audit_events`, `consent_events`, `deletion_ledger`, `erasure_requests`, `erasure_tasks`).
   - `deletion_ledger` inserts with `ON CONFLICT (target_type, target_id) DO NOTHING`.

### Verifying `deletion_ledger` Completion

Confirm all four assertions (metadata only):

```sql
SELECT id, lifecycle_state, policy_epoch
FROM public.subjects
WHERE id = '<subject_uuid>';
-- Expect: lifecycle_state = 'DELETED'

SELECT id, state, error_code, completed_at
FROM public.erasure_requests
WHERE id = '<request_uuid>';
-- Expect: state = 'COMPLETED', error_code IS NULL

SELECT target_type, target_id, erasure_request_id, deleted_objects, deleted_replicas, deleted_at
FROM public.deletion_ledger
WHERE target_type = 'SUBJECT' AND target_id = '<subject_uuid>';
-- Expect: 1 immutable row (protected by deletion_ledger_append_only trigger)

SELECT action, result, policy_epoch, created_at
FROM public.audit_events
WHERE target_type = 'subject' AND target_id = '<subject_uuid>' AND action = 'erasure.completed'
ORDER BY created_at DESC LIMIT 1;
-- Expect: result = 'OK' at the bumped policy_epoch
```

---

## RB-5: Access Revocation, `policy_epoch` & Step-Up Lockouts

### Immediate Session Suspension on `policy_epoch` Bump

- **Mechanism** (migrations `0002`, [`0010_governance.sql`](../../packages/db/migrations/0010_governance.sql), `0013_posthumous.sql`; Invariant 3):
  - Every security-relevant change — consent revocation/expiry, grant revocation/update, membership revocation/suspension, audience removal, subject freeze/deletion, voice activation/suspension/deletion, heir withdrawal — executes `app.bump_policy_epoch` / `app._bump_epoch` / `app._bump_workspace_epoch` in the **same database transaction**, incrementing both `subjects.policy_epoch` and `workspaces.policy_epoch` and enqueuing `policy_epoch.bumped` into `public.outbox`.
  - Revocation triggers immediately invoke `app._suspend_sessions(...)` in the same transaction:
    - Marks matching `ACTIVE` rows in `public.sessions` as `SUSPENDED` (`close_reason` set to `consent.revoked`, `grant.revoked`, `membership.revoked`, `audience.revoked`, or `subject.<transition>`).
    - Flags in-flight `PROCESSING` turns with `cancel_requested = true` so the turn ledger refuses to commit (`stale_epoch`).
- **Signed URL residual window (Threat T13)**: Already-issued S3 GET URLs expire within `60 s` (`signed_media_token_ttl_seconds: 60` in [`config/limits.yaml`](../../config/limits.yaml)). Sensitive streams requiring immediate cut-off are proxied server-side.
- **Emergency access cut-off verification**:
  1. Revoke the membership, grant, or audience seat (or freeze the memorial via an authority action) through the authenticated app/API.
  2. Verify no `ACTIVE` sessions remain for the revoked viewer/subject:
     ```sql
     SELECT id, state, close_reason, updated_at
     FROM public.sessions
     WHERE subject_id = '<subject_uuid>' AND state = 'ACTIVE';
     ```
  3. Confirm the `outbox-drain` schedule (`POST /api/internal/outbox-drain`, every 15 min) is publishing cleanly (`held: 0`).

### `step_up_challenges` Lockouts & Rate Limits

- **Implementation**: Migration [`0037_step_up.sql`](../../packages/db/migrations/0037_step_up.sql), [`packages/services/src/step-up.ts`](../../packages/services/src/step-up.ts), routes `POST /api/v1/step-up/request` and `POST /api/v1/step-up/verify`.
- **Enforced limits**:
  - **Code generation rate limit**: Maximum **3 codes per 15 minutes** per account (`app.open_step_up_challenge()`). Exceeding returns HTTP `429` `step_up_rate_limited`. Issuing a new code closes previous open challenges and supersedes the prior OTP at Neon Auth.
  - **Code TTL**: **10 minutes** (6-digit numeric OTP generated, emailed, and verified by Neon Auth; the code is never stored in Postgres or logged).
  - **Attempt lockout**: Maximum **5 attempts** per challenge (`app.begin_step_up_attempt()` reserves an attempt under `FOR UPDATE` before checking Neon Auth, preventing concurrent brute-force bursts). Reaching 5 attempts returns HTTP `429` `step_up_locked`.
  - **Grant freshness window**: **10 minutes** (`step_up_window_minutes: 10` in [`config/limits.yaml`](../../config/limits.yaml)).
- **Triage & recovery**:
  - **Never delete or mutate `step_up_challenges` or `step_up_grants`**: both tables are protected by `app.step_up_rows_guard()` and kept as verification evidence.
  - **Locked on attempts (`step_up_locked`) with < 3 requests in 15 min**: Instruct the user to request a fresh code (`POST /api/v1/step-up/request`). Opening a new challenge closes the locked challenge and emails a new 6-digit code.
  - **Rate-limited (`step_up_rate_limited`)**: Inspect rolling-window metadata (never email or OTP):
    ```sql
    SELECT id, created_at, expires_at, attempts, consumed_at
    FROM public.step_up_challenges
    WHERE account_id = '<account_uuid>'
      AND created_at > now() - interval '30 minutes'
    ORDER BY created_at DESC;
    ```
    Advise the user of the exact UTC time when the 3rd-newest challenge ages past 15 minutes.
  - **Undelivered emails**: Check Neon Auth email-OTP delivery logs. Note that shared Neon Auth SMTP is development-only ([`docs/security/threat-model.md`](../security/threat-model.md)).

### Privacy-Preserving Audit Log Inspection (Invariant 7)

`public.audit_events` is append-only (enforced by trigger even for the owner role, Threat T4) with a per-workspace SHA-256 hash chain. Always query **metadata columns only** — never join `assets`, `segments`, `claims`, `turns`, `capture_responses`, `voice_samples`, or `accounts.email`:

```sql
SELECT id, created_at, workspace_id, actor_id, action, target_type, target_id,
       result, reason_code, policy_epoch, trace_id
FROM public.audit_events
WHERE workspace_id = '<workspace_uuid>'
  AND created_at > now() - interval '24 hours'
ORDER BY created_at DESC
LIMIT 100;
```

---

## RB-6: Release Checklist & Smoke Verification

Run every gate below in order before promoting a release to production. Any failure blocks the release.

| # | Gate | Command | Pass Criterion |
|---|---|---|---|
| 1 | Workspace typecheck | `pnpm typecheck` | Exit `0`, zero TypeScript errors across all packages |
| 2 | Unit test suite | `pnpm test` | Exit `0`, 100% pass across all packages |
| 3 | Conversation eval suite | `set -a && source .env && set +a && pnpm eval -- --suite conversation` | Meets groundedness, abstention, and citation thresholds (uses Neon `test` branch) |
| 4 | Web lint, typegen, strict tsc & build | `cd apps/web && npx eslint src/ && npx next typegen && npx tsc --noEmit && pnpm build` | Exit `0`, zero lint/type/build errors |
| 5 | WCAG 2.1 AA accessibility audit | Start test-branch dev server (`node scripts/ui/dev-test.mjs`), then `node scripts/ui/axe-audit.mjs --base http://localhost:3000` | Exit `0`, zero WCAG 2.1 AA violations at `1440 px` and `390 px` |
| 6 | Database migrations (if any) | `pnpm db:status` → `pnpm db:migrate` (follow RB-1) | Zero pending migrations; checksums unchanged |
| 7 | Secret hygiene check | Inspect `git diff --cached` for `.env*` files and key prefixes (`AIza`, `nvapi-`, `sk-or-`, `sk_`, `AKIA`, `npg_`, `mongodb+srv://`) | Zero staged secrets |
| 8 | Live smoke verification | Public URL: `pnpm smoke -- --base https://<host>`<br>Deployment-Protected Vercel URL: `node scripts/ops/smoke.mjs --vercel-curl --deployment https://<deployment-url>` | Exit `0`, all 8 checks `PASS` (`health`, `ready` 5/5 stores, `en-AU`, `vi`, `sign-in`, `sign-up`, `/app` 307 redirect, `/api/v1/memorials` 401 `no-store`) |

### Post-Deploy Verification

1. Confirm all three Vercel schedules in [`apps/web/vercel.ts`](../../apps/web/vercel.ts) (`outbox-drain`, `lease-sweeper`, `voice-reconcile`) complete with HTTP `200` on their next 15-minute tick.
2. Run the live operator SLO check (read-only metadata query over Postgres `public.turns` and optional MongoDB `talk_metrics` — zero subject content, zero secrets printed, Invariant 7):
   ```bash
   set -a && source .env && set +a
   # Production (default NEON_POSTGRES_URL; zero-turn staging exits 0 as not_measured unless --fail-on-empty):
   pnpm ops:slo-check -- --live --days 7

   # Staging / test-branch verification (safe read-only against NEON_POSTGRES_URL_TEST):
   pnpm ops:slo-check -- --live --db-url-env NEON_POSTGRES_URL_TEST --days 7 --json
   ```
   - `--days` defaults to `7` (clamped `1..90`). If MongoDB env (`MONGODB_APP_URI` / `MONGODB_URI`) is unset, voice telemetry is skipped gracefully (`mongo: "unconfigured"`).
   - Hard SLO breaches (TTFA p50/p95, barge-in stop p95, server stages p95, failure rate, outcome-unknown rate) exit `1`; configuration/connection errors exit `2` with all credentials redacted.
   - For a per-stage p50/p95/max breakdown, also run `pnpm --filter @posthumous/evaluation latency -- --days 7` and verify objectives in [`docs/ops/slo.md`](./slo.md).
3. Record the verified release commit, migration head, and smoke verification outcome in `BUILD_STATE.md`.
