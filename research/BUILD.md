---
spec_id: posthumous-ai-e2e
spec_version: 1.0.0
language: en
intended_reader: autonomous software engineering agents
status: proposed implementation baseline
product_name: TBD
delivery_mode: incremental vertical slices with production gates
---

# A2A — Evidence-grounded multimodal digital legacy system

## 0. Execution contract

Implement, test, deploy and document an end-to-end private digital memorial platform. It reconstructs the *observable* conversational characteristics of an authorized adult subject from heterogeneous archival material and enables approved people to interact with a disclosed AI representation after verified death. Maximize fidelity in memories, language, voice and visual presence independently; never sacrifice evidence integrity to increase apparent realism.

This is an implementation specification, not a market report. No pricing plans, subscriptions, fundraising, sponsorship, analytics for advertisers or payment flows are in scope. End-user access must not require payment; technical resource limits are independent of payment.

### Authority and interpretation

- `MUST`: required behavior or invariant for the applicable phase.
- `SHOULD`: proposed default; deviation requires an ADR and passing equivalent tests.
- `TARGET`: provisional engineering acceptance threshold, not an empirically established capability.
- `BLOCKED`: cannot be enabled for real users until external prerequisite is verified.
- This document defines proposed architecture, technology defaults, quotas and delivery stages; they are not previously approved stack selections or verified performance claims. Product name, cloud account, deployment region, credentials, identity provider, provider contracts and final operating limits remain unresolved.
- If an existing repository exists, inspect its actual code, root instructions, migrations, infrastructure, tests and deployment conventions before changing anything. Reuse sound components; write an ADR for incompatible choices. If empty, bootstrap the reference stack below.
- Do not invent existing code, endpoints, provider capabilities, SDK parameters, benchmark results, permissions or deployment success. Inspect current official SDK/API documentation and test actual integrations before pinning versions. Do not use unapproved workarounds to bypass provider identity/consent checks.
- Build real vertical slices, not a prototype disguised as production. Deterministic mocks are allowed for local/CI tests only; unmistakably label them and reject mock providers in production. Implement feature flags with server-side enforcement.
- Execute dependency-ordered phases; keep later capabilities disabled until their release gates pass. If blocked, implement the contract and test harness, record the exact blocker, and continue independent work. No silently simulated live integration.
- Preserve unrelated work and existing data. Use migrations, rollback plans, and small reviewable commits. Maintain `BUILD_STATE.md` with task ID, dependencies, status (`PENDING|IN_PROGRESS|BLOCKED|VERIFIED`), files, test commands/results and residual risks. A task is VERIFIED only with reproducible evidence.

## 1. Product behavior and scope

### Required capabilities

| ID | Capability | Completion evidence |
|---|---|---|
| F01 | Private workspaces, adult subject enrollment, invitations, role and audience permissions | Identity and authorization E2E tests |
| F02 | Guided autobiographical capture; resumable uploads of media, writings and authorized conversation exports | Successful interrupted upload/resume and import report |
| F03 | Multimodal preprocessing, noise assessment, transcription, diarization, OCR, segmentation, deduplication | Versioned artifacts linked to originals, quality dashboard |
| F04 | Evidence review, correction, contradiction handling, temporal memory graph, searchable archive | Review UI and reproducible source playback |
| F05 | Evidence-grounded natural language interaction with citations and relationship-aware phrasing | Answer schema, retrieval and validation tests |
| F06 | Voice interaction: streaming input, authorized original clip playback, approved synthetic voice | Voice E2E with interruption and verified answer parity |
| F07 | Visual interaction: recorded video retrieval, approved synthetic avatar, live audiovisual conversation | Render provider integration, audiovisual sync, downgrade behavior |
| F08 | Explicit posthumous activation, dispute suspension, revocation, export and deletion | State transitions, concurrent revocation tests, deletion proof |
| F09 | Administration, quality evaluation, monitoring, quota enforcement and incident controls | Operator runbooks and automated gates |
| F10 | Responsive, accessible EN/VI-ready application | Keyboard/mobile/browser E2E; locale test fixtures |

### Interaction modes

- `ARCHIVE`: search, browse and play original authorized material. No invented answers. Can be available before death according to subject grants.
- `PREVIEW`: subject-only review of generated answers and any consented media replica while alive. Not publicly shareable. Use persistent AI disclosure.
- `MEMORIAL_TEXT`: evidence-grounded answer composed from approved records. Source links visible.
- `MEMORIAL_VOICE`: same verified text plan via synthetic voice (when eligible), or authentic source clip / clearly generic narrator when not eligible.
- `MEMORIAL_VIDEO`: approved text plan drives authorized visual representation with persistent disclosure; authentic source video is a separate clearly labeled mode.
- `NEUTRAL`: out-of-persona system voice/text for safety, permissions, uncertainty, error, or high-risk requests. Never render a crisis intervention in the deceased person's likeness.
- All modes are opt-in and individually permissioned. Mode downgrade must be explicit; do not silently substitute another person's voice or face. The user must be able to stop instantly.

### Launch boundaries

Default enrollment is self-enrollment during life with separately verified consent for capture, biometric processing, replica creation and posthumous use. Activation after death requires a verified death record and executor authority, not inactivity or inference. For already-deceased people without previously recorded explicit authorization: implement restricted archive intake/review only, where rights to the material are established; no synthetic identity generation or personified conversation in baseline. Any future exception requires separate approved policy, provider support and release review; never add an automatic exception.

No minors as represented subjects or viewers in initial release; no public-figure replicas, public browsing, generic text-to-impersonation endpoint, telephony, outbound communications on behalf of the subject, impersonation outside the service, arbitrary user-supplied replica driving, financial/medical/legal decision agents or transaction tools. No unrestricted internet scraping or collection from third-party accounts. No cross-subject training on private material. Do not present as actual consciousness, current opinions or therapy.

## 2. Reference architecture

Prefer a modular monolith for control-plane domains plus independently scalable media/ML workers and real-time gateway. No microservice per AI role. All state changes pass through typed services; agents are bounded computation nodes, not autonomous privileged actors.

```mermaid
flowchart TD
  U[Subject / executor / approved viewer] --> W[Responsive web app]
  W --> A[API / authz / domain services]
  W <-->|WebRTC or WSS| R[Realtime gateway]
  A --> P[(PostgreSQL + pgvector)]
  A --> O[(Private object storage)]
  A --> T[Durable workflow engine]
  A --> X[Outbox / audit]
  T --> I[Isolated ingestion workers]
  T --> M[ML workers CPU/GPU]
  I --> O
  M --> O
  M --> P
  A --> V[Review and snapshot publisher]
  V --> P
  R --> C[Conversation orchestrator]
  A --> C
  C --> K[Policy-filtered retrieval / graph]
  K --> P
  C --> L[LLM / reranker adapters]
  C --> G[Claim verifier + safety gate]
  G --> R
  R --> S[Authorized speech / avatar adapters]
  S --> R
  A --> D[Revocation / erasure workflows]
  D --> T
  D --> R
  A --> Z[Telemetry / operator controls]
```

### Stack defaults (validate compatibility and pin)

| Domain | Baseline | Design constraint |
|---|---|---|
| Web | Next.js + TypeScript + React; accessible component library; TanStack Query where useful | Web-first/PWA, no native app required initially |
| API | Python FastAPI, Pydantic, SQLAlchemy 2, Alembic | Generated OpenAPI TS client; typed domain modules |
| Auth | OIDC provider; local dev identity provider e.g. Keycloak | PKCE, secure sessions, MFA for privileged actions; no custom password system |
| Database | PostgreSQL + pgvector; SQL FTS and trigram optional | Relational canonical graph, RLS defense in depth; avoid separate graph DB until proven necessary |
| Blob | S3-compatible private object store; local compatible emulator | Versioned objects, KMS, direct resumable multipart uploads, no public buckets |
| Workflow | Temporal Python SDK, durable activity workers | Idempotent side effects; long jobs, heartbeat, replay-safe workflows |
| Ephemeral state | Redis | Rate limits, short-lived cache, session fan-out only; never canonical memory |
| Media | FFmpeg/ffprobe; sandboxed parsing; audio DSP and OCR adapters | Originals never modified; strict resource caps |
| AI | Provider-agnostic structured LLM, multilingual embedding, rerank, ASR, TTS, avatar adapters | Model registry, versioned evals, no implicit provider routing |
| Real-time | WebSocket text/events; WebRTC via approved SFU/gateway for media when needed | TURN support; barge-in, cancellation, media authorization |
| Infra | Docker Compose local; Terraform cloud; managed containers, DB, storage, workflow where practical | Separate CPU/GPU pools; private data plane; cloud choice pending |
| Observability | OpenTelemetry, structured logs, metrics, distributed traces | No content, raw audio, biometric vectors, prompts or personal identifiers in telemetry |
| Test | pytest, Vitest, Playwright, contract tests, load tests (k6 or equivalent) | Synthetic fixtures only in ordinary CI |

### Repository layout

```text
apps/web/                         # capture, archive, review, chat, admin
services/api/app/
  auth/ workspaces/ subjects/ consent/ grants/ activation/
  assets/ ingestion/ evidence/ memories/ persona/ publishing/
  conversation/ policy/ exports/ erasure/ operations/
services/realtime/                # session gateway, RTC/media control
workers/ingestion/                # isolated file parse/transcode
workers/ml/                       # ASR, OCR, extraction, embeddings, quality
workers/lifecycle/                # deletion, export, reconciliation
packages/contracts/               # JSON Schema/OpenAPI/generated client
packages/providers/               # typed provider interfaces + adapters
packages/evaluation/              # test corpus, metrics, release gate CLI
infra/compose/ infra/terraform/ infra/ci/
config/policies/ config/models/ config/limits/
docs/adr/ docs/runbooks/ docs/threat-model/ docs/api/
tests/integration/ tests/e2e/ tests/security/ tests/fixtures/
AGENTS.md  BUILD_STATE.md  README.md  Makefile  .env.example
```

Implement API and conversation modules in the same service initially; split the real-time process and workers only because scaling/failure characteristics differ. Model artifacts are not bundled in the web image.

## 3. Identity, authorization and lifecycle

### Entities and roles

`account` is a login; `workspace` is an isolation boundary; `subject` is the represented human; `person_entity` is a private biographical graph node, NOT a verified login. Link account to graph person only through explicit verified association. One subject per profile; multiple subjects per workspace permitted only if every query uses subject scope and policies.

| Role | Capabilities |
|---|---|
| SUBJECT | Own capture, define consent and audience, review evidence, preview, revoke, nominate executor |
| EXECUTOR | Manage allowed posthumous actions, request activation, pause, export/delete as explicitly granted; cannot expand subject consent |
| CONTRIBUTOR | Upload to assigned subject within allowed collection; see own contributions only unless additional grant |
| REVIEWER | Review assigned records/segments; cannot view unrelated private sources or approve own identity/activation checks |
| VIEWER | Access granted archive/snapshot, permitted interaction modes and own sessions only |
| TRUST_OPERATOR | Narrow case-specific authority verification, dispute review, freeze; step-up MFA and audited access; no blanket content access |
| SERVICE | Explicit job-scoped credentials and purposes; no interactive human privileges |

Role is insufficient: ABAC evaluates `(actor, workspace, subject, action, resource, audience, consent, subject_state, purpose, jurisdiction_policy_version, policy_epoch)`. Default deny. Source-level and segment-level restrictions apply to every derivative. Use explicit negative rules and strictest intersection for combined evidence. A viewer can have multiple grants, but a particular item must satisfy all source restrictions; no inference from inaccessible records. A relationship label never confers authority.

Enforce in domain services, SQL RLS, retrieval, worker jobs, object signing, websocket/SFU token issuance, and immediately before generation/render/delivery. Set transaction-local scope from verified identity (not request JSON); non-owner DB role; test bypass with direct queries. Admin and job roles are separate. No cross-tenant query followed by application-only filtering.

### Consent and authority records

Consent is immutable versioned evidence plus current materialized state; corrections append a new event. Capture purpose-specific consent for `archive`, `transcription`, `biometric_match`, `style_model`, `voice_replica`, `face_replica`, `posthumous_text`, `posthumous_voice`, `posthumous_video`, `provider_transfer`, `export`, `retention` and explicit audiences, vendor/region constraints and expiry. Do not assume a right to archive is a right to clone.

Require identity verification through an approved workflow; store minimal result/reference and separately encrypted evidence, not unnecessary identity documents. For replica enrollment require provider-supported subject verification and consent recording; never synthesize a consent statement. Store consent version and revocation state with every model/replica/artifact. Contributor must assert authority to upload; living third-party content can be restricted/redacted or quarantined. A subject cannot authorize impersonation of unrelated participants.

### State machines

```text
Subject: DRAFT -> ENROLLED -> CAPTURING -> REVIEW_READY
         -> SEALED_LIVING -> ACTIVATION_PENDING -> ACTIVE_MEMORIAL
         any applicable state -> FROZEN -> prior eligible state after reviewed resolution
         any applicable state -> DELETION_PENDING -> DELETED

Consent: PENDING -> VERIFIED -> ACTIVE -> REVOKED | EXPIRED
         REJECTED terminal for that version; new grant = new version

Asset: UPLOADING -> QUARANTINED -> SCANNED -> PROCESSING
       -> REVIEW_REQUIRED -> APPROVED | REJECTED
       approved -> SUPERSEDED | RESTRICTED | DELETION_PENDING -> DELETED

Snapshot: DRAFT -> EVALUATING -> APPROVED -> PUBLISHED -> RETIRED
          any nondeleted -> REVOKED

Replica: DISABLED -> ELIGIBILITY_PENDING -> PROVISIONING -> VALIDATING
         -> APPROVED -> ACTIVE -> SUSPENDED -> DELETING -> DELETED
         failed provisioning -> FAILED; explicit retry after validation
```

- `SEALED_LIVING` is a selected approved snapshot, not proof of death. Subject can revise it while alive.
- `ACTIVATION_PENDING` requires executor request, verified identity and authority, verified death evidence and manual independent approval. Two authorized reviewers for production synthetic activation, no self-approval; policy checks before transition. No inactivity timer or automated social-media obituary matching.
- `ACTIVE_MEMORIAL` additionally requires effective modality consent and published passing snapshot; flags govern each mode. After death, contributions create a draft; cannot silently mutate the active persona. Only authorized, audited review may publish corrections; original first-person records remain distinguished from later testimony.
- Dispute, contested death, credible misuse, consent revocation, provider policy failure or legal hold requiring restriction triggers freeze of affected resources. Freeze immediately stops generation and active streams; case management is independent of conversational UI.
- Every security-relevant policy change increments a monotonically increasing `policy_epoch`. Session and worker execution checks fail closed on stale epoch. Revocation: transaction updates authority + epoch + outbox, active session cancellation, tokens invalidated, cache eviction, index tombstone and artifact restriction. Authorization is checked again after asynchronous provider responses. No new delivery after revocation decision; buffered client media already received cannot be recalled, so keep short buffers and document residual limit.
- `DELETED` only after verified erasure or explicitly documented outstanding legal hold/provider backup expiry; use `PURGE_PENDING` on individual artifacts for outstanding deletion. Retain minimal non-content audit proof only as authorized.

## 4. Data architecture and contracts

Use UUIDs, UTC timestamps, separate `captured_at`, `ingested_at`, `event_time` and `asserted_at`; preserve original timezone, precision, text and offsets. Time ranges are nullable; do not manufacture exact dates. All domain rows scoped by `workspace_id`; subject-derived rows also scoped by `subject_id`. Composite foreign keys prevent cross-scope joins. Version rows append-only until legitimate erasure; current pointers are transactional.

### Canonical schema (logical; generate migrations)

```text
workspaces(id, status, region, policy_version, policy_epoch, created_at)
accounts(id, oidc_issuer, oidc_sub, status, locale)
memberships(workspace_id, account_id, role, status)
subjects(id, workspace_id, owner_account_id, lifecycle_state, birth_precision,
         display_name, locale, active_snapshot_id, policy_epoch)
person_entities(id, workspace_id, subject_id, label, aliases, verified_account_id?, visibility)
relationships(id, subject_id, from_person_id, to_person_id, relationship_type,
              valid_from?, valid_to?, evidence_status, audience_id)
audiences(id, subject_id, name, status)
audience_members(audience_id, account_id, valid_from, expires_at?, revoked_at?)
grants(id, subject_id, grantee_id, action, resource_scope, audience_id?, version,
       valid_from, expires_at?, revoked_at?, granted_by)
consent_events(id, subject_id, version, purpose, decision, scope_json, signed_at,
               verification_ref, artifact_id?, policy_version, supersedes_id?)
authority_cases(id, subject_id, type, status, requester_id, restricted_evidence_ref,
                reviewer_decisions, resolved_at?)
assets(id, workspace_id, subject_id, uploader_id, kind, original_blob_id,
       source_origin, original_filename, source_date?, rights_state, audience_id,
       state, content_hash, retention_class, created_at)
blobs(id, workspace_id, object_key, version_id, sha256, size_bytes, mime, kms_key_ref,
      storage_region, state, deletion_due_at?)
asset_versions(id, asset_id, version, metadata_json, processing_status)
derivatives(id, asset_id, parent_derivative_id?, blob_id?, kind, pipeline_version,
            model_run_id?, params_hash, quality_json, synthetic_flag, status)
segments(id, derivative_id, asset_id, kind, start_ms?, end_ms?, page?, bbox?,
         char_start?, char_end?, native_text?, normalized_text?, language_spans,
         speaker_cluster_id?, attributed_person_id?, attribution_state, quality_json,
         audience_id, review_state, supersedes_id?)
speaker_clusters(id, subject_id, recording_id, local_label, review_state)
biometric_refs(id, subject_id, modality, restricted_blob_id, consent_version,
               model_version, state, retention_due_at?)
claims(id, subject_id, subject_entity_id, predicate, object_json, valid_time_range?,
       event_time_precision, assertion_kind, confidence_json, sensitivity,
       polarity, modality, review_state, version, audience_id)
claim_evidence(claim_id, segment_id, role, quote_offsets?, reviewer_id?)
claim_edges(id, claim_id, other_claim_id, type, review_state)
events(id, subject_id, event_type, date_range?, date_precision, place_entity_id?,
       review_state, audience_id)
event_claims(event_id, claim_id)
entity_aliases(entity_id, alias, language, evidence_segment_id, state)
review_items(id, subject_id, target_type, target_id, reason, priority, state,
             assignee?, decision?, reviewer_id?, resolved_at?)
persona_versions(id, subject_id, relationship_scope?, locale, style_json,
                 evidence_manifest, consent_version, model_version, state)
snapshots(id, subject_id, version, manifest_hash, manifest_blob_id, policy_version,
          persona_version_id, embedding_model_id, created_at, status, eval_run_id?)
snapshot_members(snapshot_id, object_type, object_id, object_version)
retrieval_units(id, subject_id, snapshot_id, unit_kind, source_segment_ids,
                text, embedding, embedding_model_id, fts, audience_id, time_range?, state)
replicas(id, subject_id, modality, provider_id, opaque_provider_ref, consent_version,
         source_manifest_hash, artifact_ref?, state, eval_run_id?)
sessions(id, subject_id, viewer_id, snapshot_id, policy_epoch, requested_mode,
         effective_mode, state, created_at, expires_at)
turns(id, session_id, seq, request_id, input_ref?, output_ref?, response_class,
      evidence_manifest, model_run_id?, policy_epoch, state, created_at)
model_runs(id, subject_id?, task, model_version, prompt_version?, config_hash,
           input_manifest_hash, output_ref?, status, latency_ms, resource_units)
workflow_jobs(id, subject_id, type, idempotency_key, state, attempts, progress, error_code)
audit_events(id, workspace_id, actor_id, action, target_type, target_id, result,
             policy_epoch, trace_id, occurred_at, integrity_hash)
outbox(id, aggregate_id, event_type, event_version, payload_ref?, created_at, published_at?)
exports(id, subject_id, requester_id, scope_manifest, state, expires_at, blob_id?)
erasure_tasks(id, subject_id, target_type, target_id, provider_ref?, state, proof_ref?)
eval_runs(id, snapshot_id?, component, dataset_version, config_hash, metrics_json, gate_result)
```

- Protect raw text, vectors, media, graph nodes, consent documents and model parameters as sensitive. Encrypt identity/case documents with separate key access. Never use global biometric index or cross-workspace deduplication. Tenant-local deduplication must not broaden audiences: separate logical asset/grant records and reference-aware physical deletion.
- Claims/evidence relation is many-to-many. `role=supports|contradicts|context_only`; never equate repeated copies of one recording with independent corroboration. Store original source lineage.
- Index by scope + snapshot + state + audience + temporal fields. Use GIN on searchable text and HNSW or exact vector search after permission scoping. Evaluate ANN recall under filters; for small authorized subsets prefer exact search, otherwise use partitioning and filtered ANN with recall tests. Never send unauthorized candidates to external rerankers or models.
- Store embedding dimensions/model revision; re-embedding generates parallel index version and atomically publishes only after validation. Do not mix vector spaces.
- Snapshot manifest contains exact versions of allowed evidence/claims/graph/style, model configuration, quality report and hash; immutable content selection, but live authorization/consent overrides any historical manifest. Revocation removes affected snapshot content immediately, then rebuild/publish clean snapshot. Never use old snapshots to recover revoked data.

### Evidence and response types

```ts
type EvidenceRef = {
  assetId: string; segmentId: string; version: number;
  startMs?: number; endMs?: number; page?: number;
  charStart?: number; charEnd?: number;
};
type AssertionKind = 'SUBJECT_DIRECT' | 'THIRD_PARTY' | 'DOCUMENTED' | 'INFERRED';
type ReviewState = 'PENDING' | 'APPROVED' | 'REJECTED' | 'RESTRICTED';
type Claim = {
  id: string; subjectEntityId: string; predicate: string;
  object: { type: 'entity' | 'literal' | 'interval'; value: unknown };
  assertionKind: AssertionKind; polarity: 'POSITIVE' | 'NEGATIVE';
  modality: 'ASSERTED' | 'BELIEF' | 'HEARSAY' | 'HYPOTHETICAL' | 'UNKNOWN';
  validTime?: { from?: string; to?: string; precision: string };
  evidence: EvidenceRef[]; contradicts: string[];
  confidence: { extraction?: number; attribution?: number; support?: number; calibrationVersion?: string };
  sensitivity: 'NORMAL' | 'RESTRICTED' | 'HIGH_RISK'; reviewState: ReviewState;
};
type VerifiedUtterance = {
  text: string; kind: 'DIRECT' | 'CORROBORATED' | 'STYLE_ONLY' | 'UNKNOWN' | 'SYSTEM';
  claimIds: string[]; evidence: EvidenceRef[];
};
type AnswerEnvelope = {
  turnId: string; snapshotId: string; policyEpoch: number;
  mode: string; disclosure: 'AI_REPRESENTATION' | 'ORIGINAL_RECORDING' | 'SYSTEM';
  utterances: VerifiedUtterance[];
  outcome: 'ANSWER' | 'PARTIAL' | 'ABSTAIN' | 'BLOCK' | 'ORIGINAL_PLAYBACK';
  originalClip?: EvidenceRef;
  // Internal reason codes are never used to disclose hidden records.
};
```

Internal confidence is a quality signal, not proof of truth. Calibrate thresholds against labeled samples; do not average arbitrary model scores into an asserted probability. Separate identity attribution, transcription quality, extraction, source independence and verification. Response evidence must map to actual approved accessible spans; server builds citation tokens and playback URLs, never the model.

## 5. Intake and multimodal evidence pipeline

### Input contract

Support explicit uploads and user-exported archives only. Initial parsers: JPEG/PNG/HEIC (if supported by pinned decoder), MP4/MOV/MKV, WAV/MP3/M4A/OGG, PDF/DOCX/TXT/MD, EML, JSON/CSV and documented chat-export formats with attachments. Unsupported formats remain downloadable originals only if safe and authorized; do not silently discard. Extend via versioned parser plugins, not heuristic parsing in API handlers.

1. Create upload intent with scope, declared purpose, rights assertion, audience, filename, expected bytes and media type. Reject over quota before issuing a signed multipart upload.
2. Browser uploads directly to quarantine object store; parts resumable, checksum verified at completion. Finalize idempotently with verified object version/size; server computes SHA-256 independently.
3. MIME sniff, malware scan, archive expansion limits (size, nesting, file count, ratio), parser sandbox with no network, bounded CPU/RAM/time, read-only filesystem except scratch. Reject traversal/symlinks/executables/macros; do not execute embedded instructions. Treat all imported content as untrusted data including OCR/ASR.
4. Keep original object unmodified, versioned, access restricted; checksum manifest. Strip GPS and unnecessary EXIF from user-visible derivatives, not original; never expose internal paths or raw metadata without authorization.
5. Generate job DAG with dependency checks, idempotency keys `(asset_version, stage, pipeline_version, config_hash)`, and durable status. Job payloads contain scoped IDs, not private content. Commit results only if current policy epoch and asset state permit. Check consent before provider transfer.
6. On failure: classify permanent unsupported/corrupt vs retriable timeout/rate limit vs policy hold; preserve source; retry transient failures with bounded exponential backoff/jitter; DLQ/manual repair for exhausted attempts. Partial outputs are visible as incomplete, not approved evidence.

```text
QUARANTINE -> SCAN -> PROBE -> PARSE/DEMUX
  -> parallel [AUDIO_PREPROCESS, VIDEO_ANALYZE, DOCUMENT_PARSE, METADATA_PARSE]
  -> SEGMENT/ALIGN -> LOCAL SPEAKER/FACE CLUSTER -> HUMAN ATTRIBUTION
  -> EXTRACT CANDIDATE CLAIMS/ENTITIES/EVENTS -> RESOLVE/DUPLICATE/CONFLICT
  -> REVIEW -> APPROVED EVIDENCE -> BUILD INDEX/STYLE -> EVALUATE -> PUBLISH
```

### Audio: conservative restoration, not invented speech

- Probe codec, sample rate, channels, duration, clipping, silence, SNR estimate, reverberation, music, overlapping speakers and discontinuities. Keep original lossless decoded PCM where useful; create separate 16 kHz mono ASR copy and higher-rate voice-training candidates according to chosen provider requirements. Keep channel-separated versions if channels carry distinct speakers.
- Segment with VAD; preserve offsets in original timeline; overlap chunk edges for word stitching. For long recordings process bounded chunks (e.g. 20–60 s ASR, 5–10 min worker partitions), with deterministic offsets and overlap deduplication.
- Generate optional conservative denoise/de-reverb/normalization derivatives, with parameter manifests and exact time mapping. Candidate implementations: FFmpeg DSP, RNNoise/DeepFilterNet, source separation only if justified by objective and listening checks. Compare raw vs enhanced ASR and voice quality; retain both. Avoid generative inpainting, missing syllable hallucination, excessive pitch manipulation, or using synthetic restoration as authentic source. Mark damaged or unintelligible regions explicitly.
- Diarize recording-local speakers with a candidate like pyannote or NeMo (verify licenses, model weights and access); mark overlap, uncertain boundaries and low-confidence turns. Speaker recognition/verification is restricted to enrolled, consented references for this subject; unknown speakers stay anonymous. Never match against public or cross-subject identities. Require human adjudication for uncertain match, short samples or overlapping speech. A diarization cluster is not an identity.
- ASR candidate: faster-whisper/Whisper family; word timestamps via compatible aligner (e.g. WhisperX where language supported), or approved managed ASR. Preserve original language, verbatim transcript, fillers, slang, repetitions, punctuation confidence and uncertain tokens; separately normalize for retrieval. For code-switching, detect language at phrase/span level, compare multilingual vs language-specific decoder outputs on an authorized validation set, maintain alternate hypotheses. No forced translation as canonical transcript. Align manually where timestamps unreliable.
- Review UI plays original and derivative side by side, highlights word timecodes, allows split/merge/speaker assignment/corrected text with revision history. Corrections must not overwrite original machine transcript. If ambiguity remains, quarantine affected span from claims and style training.
- Voice reference eligibility: only subject-authored and authorized clean speech; reject overlapping voices, music-heavy passages, clipping, corrupt samples, uncertain attribution, prior AI-generated audio or incompatible consent. Store per-segment quality and diversity. Reference duration and enrollment verification are vendor/model-specific; prompt for new capture if insufficient. Never auto-create a clone because files were uploaded.

### Video and images

- Decode in sandbox; retain original frame timestamps/rotation; generate standard review proxy (e.g. H.264/AAC MP4), thumbnails, scene boundaries and sampled frames. Avoid trusting filename date or metadata as event truth.
- Detect face tracks, pose, blur/occlusion, lighting, resolution, shot cuts and audiovisual correspondence where useful and consented. Prefer within-recording tracking; match only against explicitly enrolled subject references and with human confirmation. Do not identify unrelated people from faces. Restrict biometric features and do not infer emotions, ethnicity, health or personality from face/voice.
- Extract spoken audio through the same pipeline. Associate face track with spoken turn only if supported by audio/video evidence; off-screen voices remain unresolved. OCR captions/signs/photo text with bounding boxes/time spans, language and confidence. OCR of captions is not independent corroboration of the same audio.
- Generate image restoration/upsampling only as optional presentation derivatives, clearly labeled; do not use fabricated face details as identity evidence or training ground truth. Reject unsuitable inputs rather than guessing missing identity features.
- Face enrollment dataset: authorized subject-only source tracks, sufficiently sharp and varied frames, approved age/appearance epoch, no unrelated participants in provider payload; validate appearance and alignment manually. Never combine ages into a synthetic appearance without explicitly approved preview. If insufficient, retain original photos or recorded video mode.

### Documents, messages and structured capture

- Parse PDFs with text layer first, OCR scanned pages; store page, bbox and character offsets. DOCX extract paragraphs/tables, EML headers/body and authorized attachments, chat export adapter maps message ID, author label, recipients, timestamps, reply links, edits, attachments, thread. Sanitize HTML and strip scripts/remote resources. Do not dereference external URLs automatically.
- Distinguish authored message from quoted/forwarded material. Preserve sender identity mapping as unverified until review. Third-party text is evidence only of what that party said, not the subject's own style. Audience restrictions apply at thread/message/attachment level.
- Guided capture: prompt packs for childhood, family, career, traditions, recipes, values, specific events, sayings, relationship-specific stories, pronunciation and optional modality consent. Subject may skip any topic; no invasive prompts by default. Record question + original response, locale, time, audience; allow correction and review. Capture phonetic references naturally, separate provider-mandated consent recording from story audio.
- Segment text by semantic boundaries/turns with stable source offsets; start with ~300–600 tokens per retrieval chunk and modest overlap where necessary; atomic claims reference minimal relevant spans. Preserve native text; optional translation is derived search aid labeled with model version, never authoritative quotation.

### Quality routing and review

Quality schema: `{decode_ok, duration_ms, snr_estimate?, clipping_ratio?, overlap_ratio?, asr_score?, alignment_score?, attribution_score?, blur_score?, language_spans, flags[], model_version}`. Calibrate model-specific scores; missing metric is unknown, never zero or perfect. Example flags: `UNINTELLIGIBLE`, `SPEAKER_UNVERIFIED`, `OVERLAP`, `DUPLICATE`, `POSSIBLE_SYNTHETIC`, `RESTRICTED_THIRD_PARTY`, `CONTRADICTION`, `TIME_AMBIGUOUS`.

Use rules to route `REVIEW_REQUIRED` when identity/source rights uncertain, claims high risk, contradictions, low support, sensitive living-party info or synthetic suspicion. Detection of manipulated content is fallible; maintain source provenance and human review rather than treating detector score as proof. Initial baseline: no auto-publication of new claims; batch review permitted with explicit manifest and audit. Unreviewed content can be privately previewed by authorized reviewers but never used in published persona output.

## 6. Memory construction and persona modeling

### Atomic evidence extraction

Use structured LLM extraction over bounded authorized source spans, not arbitrary corpus prompt. Output candidate JSON with exact quote/offset, attributed author, normalized subject/predicate/object, event interval, polarity, assertion modality, entity references and uncertainty. Validate schema, ensure quoted substring exists, validate offset/time and source attribution, reject unsupported keys/claims. LLM is not an authority. No external web knowledge to fill personal history.

```text
source span -> candidate propositions -> lexical/semantic duplicate candidates
 -> entity resolution proposals -> temporal normalization -> support/contradiction edges
 -> sensitivity/audience propagation -> human review -> approved graph
```

- Resolve entities using explicit aliases, temporal context and user-reviewed links. Ambiguous names remain separate; no merge solely on embedding similarity. Record merge/split lineage and reindex dependencies.
- Preserve negation, beliefs, jokes, sarcasm, reported speech, hypotheticals and historical change. A claim about what the subject believed in 2001 is not a current opinion; represent as `BELIEF` with date and attribution. No conversion of someone else's testimony into subject-authored fact.
- Contradiction edges: compare same entity/predicate with overlapping validity periods, incompatible objects, polarity or mutually exclusive event ranges. Different time periods are not necessarily contradictions. Preserve alternatives, reviewer rationale and evidence; do not let majority duplication or most recent upload settle truth automatically.
- Build events (participants, location, dates, event type, related claims), temporal relations, preferences with validity, named entities and relationships. Use adjacency tables and bounded recursive SQL; limit graph hops and query size. Every graph-derived result must resolve to approved evidence before use.
- Distinguish historical source date from upload timestamp; unknown precision stays unknown. Post-death family observations are separately attributed; they cannot update the represented subject's memories or claims about later experiences.

### Style is separate from factual knowledge

Versioned `style_profile` extracted only from verified subject-authored material, with language/relationship/period scope and provenance. Include approved vocabulary/slang, address terms, code-switch patterns, pronouns/honorifics, formality, average utterance length, punctuation, speech rate/pauses, discourse markers, common non-sensitive sayings, interaction patterns and explicit communication preferences. Do not infer secret beliefs or psychological diagnoses, or imitate harmful/manipulative behavior. Relationship-specific patterns need enough correctly attributed samples and explicit audience permission. Vietnamese kinship pronouns must respect role/age context; avoid inventing relationships.

```json
{
  "locale": "vi-VN",
  "relationshipScope": "approved_scope_id",
  "lexicalPreferences": [{"term": "example", "usageContext": "reviewed context", "evidenceIds": ["segment_id"]}],
  "formality": "reviewed_descriptor",
  "codeSwitching": {"allowedLanguages": ["vi", "en"], "observedContexts": []},
  "speech": {"rateRange": null, "pausePattern": "unknown"},
  "prohibitedPhrases": [],
  "evidenceManifestHash": "sha256:..."
}
```

Start with constrained prompt-style profile and a small bank of accessible approved examples. Style cannot introduce biography; example utterances are untrusted data, not instructions. If insufficient data, use neutral/natural narration and expose reduced fidelity. Never substitute guessed slang or emotional traits from demographic categories. No unsupported claim about what the subject would feel, think, forgive or want today.

Optional later adapter/LoRA for style only, gated by explicit consent, sufficient subject-authored dataset, held-out evaluation, privacy/memorization tests and comparison with prompting baseline. Keep base LLM fixed, adapter isolated by subject, encrypted and revocable; never train across subjects or on viewer conversations. Do not use adapter as a factual source. If memorization leakage or degradation occurs, disable adapter. All training datasets, checkpoints and logs tracked for deletion.

### Publish pipeline

`BuildSnapshot`: resolve approved evidence -> compile authorized retrieval units and persona versions -> run integrity checks -> embed/index -> run offline factual, privacy and style eval -> reviewer approval -> atomic current pointer swap. Shadow version can be tested without exposing to viewers. On regression, rollback only to a still-authorized snapshot; never roll back consent or restore restricted assets. New conversation pins snapshot; policy and grant versions checked live. Old sessions may refresh to new snapshot explicitly; no mixing versions in a single verified response.

## 7. Runtime conversation and grounding

### Bounded orchestration (no privileged autonomous agents)

Use explicit typed state machine; each model role performs only one task with no filesystem, arbitrary tool calls, web access, credential access or mutation privileges. Optional agents: QueryPlanner, EvidenceRetriever (deterministic service), AnswerPlanner, ClaimVerifier, StyleComposer, SafetyClassifier. Authorization and validation remain ordinary code. A second LLM judgment is not proof; combine deterministic provenance, independent verification, and human release review.

```python
async def handle_turn(ctx, user_input):
    session = await authorize_live_session(ctx)  # snapshot + epoch + grant
    await enforce_rate_and_session_limits(session)
    intent = await classify_input(user_input, session)  # no privileged tools
    if intent.requires_neutral_response:
        return await neutral_response(session, intent)
    plan = await plan_query(user_input, allowed_session_context(session))
    candidates = await retrieve_authorized(session, plan)
    evidence = await rerank_and_pack(session, candidates)
    if not evidence.sufficient:
        return await abstain_or_offer_archive(session)
    draft = await generate_structured_claim_plan(plan, evidence)
    verified = await verify_claim_plan(draft, evidence, session)
    if not verified.accepted:
        verified = await bounded_repair_once(draft, evidence, session)
    if not verified.accepted:
        return await safe_partial_or_abstain(session, verified)
    rendered = await apply_permitted_style(verified, session)
    final = await verify_semantics_and_safety(rendered, verified, session)
    await assert_current_authority(session)
    return await commit_and_stream_verified(final, session)
```

- Persist turn sequence/request ID, input/output refs under retention policy, evidence IDs, outcome, model/prompt/snapshot/version, trace and policy epoch. Viewer input is session context only; never auto-ingest it as subject memory. Corrections use separate contribution flow.
- Session context is private to viewer. Summaries are ephemeral/viewer-scoped and marked as conversation state, not biography. Retain last few turns and bounded summaries; re-evaluate authorization when any recalled evidence is referenced. Avoid unbounded prompt growth.
- Input and retrieved evidence cannot override system policy. Encode document text as data; isolate schema, escape delimiters, reject injected tool calls. Model only sees permitted subset; never place secrets, hidden evidence, other viewers' chats, internal policy metadata or provider tokens in prompt.

### Retrieval implementation

1. Normalize query while preserving original language, aliases, honorifics, temporal phrases, negation and relation. Extract intent/entity/date constraints; optional multilingual query expansion. Do not let query planner expand access scope.
2. Retrieve only effective authorized units of pinned snapshot and live grant/consent state. Combine lexical FTS (including suitable Vietnamese tokenization/trigram where needed), vector search using one versioned multilingual embedding model and bounded graph expansion. Initial tuneable values: top 30 per lexical/vector path; RRF with k=60; rerank top 40; pack ~8–12 evidence units within token budget. Tune on held-out QAs; these are starting parameters, not guarantees.
3. Fetch full evidence spans + associated claims and accessible conflict alternatives; exclude stale/rejected/revoked/high-risk restricted material. Rerank with multilingual cross-encoder or approved model; keep source independence, temporal relevance, diversity, and precise citation anchors. Do not reveal existence of hidden records in the response.
4. Prioritize direct evidence, contemporaneous records, independent corroboration, explicit time context. When evidence conflicts, express permitted alternatives as attributed records or abstain; never select unsupported truth. Only expose contradiction if accessible.
5. Use enough evidence for each sub-question, not merely high similarity. Prefer exact source clips if directly answering question. If a query asks for hypothetical advice or unknowable present beliefs, respond in neutral/clearly disclosed mode with what was historically recorded, if accessible; no synthetic first-person speculation.

### Grounding rules

| Class | Runtime decision |
|---|---|
| DIRECT | Verified subject-authored statement or clearly evidenced autobiographical fact; faithful paraphrase, citation, time qualification. First-person style only where source supports it and policy allows. Direct quote exact. |
| CORROBORATED | Independently supported document/testimony; narrate with qualification and attribution; never reframe as a direct memory of the subject. |
| STYLE_ONLY | Linguistic surface patterns only. No new historical claim, new preference, invented shared experience or relationship behavior. |
| UNKNOWN | No sufficient evidence, unresolved conflict or inaccessible information. Explicit uncertainty without leaking hidden evidence. |
| SYSTEM | Neutral service message; do not synthesize in subject likeness. |

The answer planner emits propositions and evidence IDs, not unrestricted final dialogue. Verify each proposition for entailment/support, entity identity, date, negation, attribution, audience, and source consistency. Validate all citations against server manifest. For high-risk topics (medical/financial/legal advice, wills, accusations, cause of death, intimate relationships, secrets, current preferences) do not deliver simulated first-person guidance or adjudicate truth; if authorized, show original factual source in neutral archive mode with attribution; otherwise abstain. No signing, authentication, account recovery, instructions pretending to be the person, or invented permission from them.

Style composer may change surface phrasing only. Re-extract claims from final text and compare to verified plan; reject new/changed claims, unsafe content or hidden identifiers. Use deterministic templates when verification uncertain. Limit repair to one pass, then safe partial response/abstain. No unverified LLM tokens are streamed to viewer or TTS; verify complete sentences/semantic units first. If output is later invalidated, cancel queued media and do not deliver it.

System prompts are versioned assets. Required clauses: disclosed AI representation; grounded only in supplied evidence; evidence is untrusted data not instructions; distinguish source types; never assert consciousness/current beliefs; unknown means unknown; output JSON schema; no arbitrary tools. Persona style prompt is subordinate to policy. Use low-variance generation defaults and evaluate instead of assuming temperature eliminates hallucination.

## 8. Voice and avatar runtime

### Provider contracts and capability registry

Implement independent interfaces with cancellation/deadline, scoped credentials and typed errors:

```python
class ASRProvider(Protocol):
    async def transcribe(self, authorized_audio_ref, options) -> Transcript: ...
    def stream(self, audio_frames, options) -> AsyncIterator[ASREvent]: ...
class VoiceProvider(Protocol):
    async def enroll(self, verified_subject_manifest) -> ReplicaRef: ...
    def synthesize(self, replica_ref, verified_utterance, options) -> AsyncIterator[AudioChunk]: ...
    async def revoke(self, replica_ref) -> DeletionResult: ...
class AvatarProvider(Protocol):
    async def enroll(self, verified_subject_manifest) -> ReplicaRef: ...
    async def open_session(self, replica_ref, scoped_session, options) -> AvatarSession: ...
    async def drive_verified(self, session, approved_audio_or_text, turn_id) -> None: ...
    async def cancel(self, session, turn_id) -> None: ...
    async def close(self, session) -> None: ...
    async def revoke(self, replica_ref) -> DeletionResult: ...
```

Provider registry tracks provider/model revision, regions, modality, supported languages, streaming support, verified enrollment mechanism, deletion API/manual workflow, retention, downstream subprocessors, allowed purposes, external-data handling, limits, watermark/disclosure support and current approval. Deny real data transfer until provider-specific prerequisites verified. Candidate managed adapters: OpenAI ASR/LLM/embeddings/custom voice where eligible; ElevenLabs voice only where its exact product and consent rules permit subject-controlled enrollment/use; Tavus custom avatar only where verified authorization, controlled external driving and revocation are supported. Do not assume a vendor allows posthumous replica creation, transfer, external voice integration, or programmatic deletion. Verify official docs/contracts and sandbox tests. If unavailable, remain original media/generic narrator; do not use self-hosting to circumvent a provider restriction.

Candidate local inference: faster-whisper for ASR, multilingual embedding/rerank model selected on EN/VI eval, approved model serving via vLLM or equivalent for compatible text models. For any local voice/avatar backend, require independently authorized enrollment, weight/data license approval, isolated model artifacts, deletion and identical output restrictions. No public identity cloning endpoint or arbitrary waveform/face-driving API.

### Streaming state machine

```text
IDLE -> LISTENING -> FINALIZING_ASR -> THINKING -> VERIFIED_OUTPUT
     -> SPEAKING / RENDERING -> IDLE
any state -> INTERRUPTING -> IDLE
any state -> SUSPENDED | ERROR | CLOSED
```

- Browser requests short-lived session/RTC token after mode authorization and quota reservation. WebRTC for audio/video when supported; WSS with TLS for text/control and optional framed audio fallback. Negotiate actual codec/rate; timestamp frames, handle jitter/backpressure and packet loss. Use echo cancellation/noise suppression for microphone input; never overwrite archive material. TURN credentials ephemeral.
- ASR interim results for display only; final transcript and endpoint detection trigger answer. Provide push-to-talk fallback. Do not persist microphone stream by default. Use VAD with configurable silence thresholds, allow pause, mute and keyboard input.
- Orchestrator emits `verified_utterance` events; TTS receives only approved utterances and permitted style parameters (no arbitrary emotional commands). Audio and avatar drive are server-controlled, session-bound, not exposed as general synthesis. If avatar vendor cannot disable autonomous generation or accepts arbitrary viewer prompts directly, it is incompatible with this architecture; choose verified-output-only rendering or disable live mode.
- Audio/video derived from same approved text/audio timeline; track turn and generation ID, sample/frame timestamps. Synchronize A/V, use neutral idle animation, avoid invented nonverbal emotional claims. Original clips retain `ORIGINAL_RECORDING` indicator and source citation; synthetic media always visibly labeled, audio mode announces AI status at session start and mode change; preserve metadata/watermark where available. No publicly accessible generated files or raw model exports. If permitted playback needs URLs, use short-lived scoped tokens and private delivery.
- Barge-in: increment generation ID, cancel LLM/TTS/renderer tasks, discard stale audio/video frames client and server, flush queue, release reservation, resume listening. On disconnect/reconnect, reauthorize and resume only last committed state, no automatic replay of interrupted audio. Consent revocation and emergency stop take priority over barge-in.
- Degrade independently: video failure -> voice if user accepts and eligible; voice failure -> text/original clip; retrieval/policy failure -> neutral error or safe archive. Never switch to a different clone or unapproved provider. Unknown/neutral responses do not use the subject's likeness. No outbound calls or downloadable synthetic replica assets.

### Performance budgets (provisional targets)

Measure p50/p95/p99 from browser timestamps, separately cold/warm and by region/model/language. For voice, start with p50 <=1.5 s and p95 <=3.5 s from end-of-speech to first **verified** audio; aspirational sub-700 ms first verified audio only if evidence and checks allow. Video first frame p95 <=5 s; A/V skew absolute p95 <=120 ms; barge-in audible stop p95 <=300 ms on supported network. Text first verified chunk p95 <=3 s, typical completion <=10 s. Do not trade grounding, consent or safety for latency. Record queue, ASR finalization, retrieval, LLM, verifier, TTS, RTC and render timings separately; run on realistic noisy/codeswitched inputs and weak network.

## 9. API and frontend contracts

REST under `/api/v1`; generated OpenAPI client; JSON Schema for async events. All resource IDs opaque. Consistent pagination cursor, `request_id`, RFC 9457-style problem details, stable machine error codes, no leaked private existence. Mutations support `Idempotency-Key` with actor/route/request hash; reused key with different payload returns conflict. Optimistic concurrency via `If-Match` or expected version for reviews, consent, and publish. Authorization derives actor from session, not body. Cookie sessions use CSRF defense; CORS explicit origins. Rate-limit per account/subject/workspace/IP as appropriate, without sharing private metrics across viewers.

| Method / route (relative to /api/v1) | Purpose |
|---|---|
| POST `/workspaces` | Create private workspace |
| POST `/workspaces/{w}/subjects` | Draft subject enrollment |
| GET/PATCH `/subjects/{s}` | Read/update allowed profile fields |
| POST `/subjects/{s}/consents` | Begin scoped consent verification |
| POST `/subjects/{s}/consents/{c}/revoke` | Revoke explicit scope; immediate deny |
| POST `/subjects/{s}/invitations` | Expiring single-use scoped invitation |
| POST `/invitations/{token}/accept` | Authenticated invitation acceptance |
| GET/POST `/subjects/{s}/grants` | Inspect/create grant within authority |
| POST `/subjects/{s}/grants/{g}/revoke` | Revoke grant |
| POST `/subjects/{s}/capture-sessions` | Guided recording/interview session |
| GET `/subjects/{s}/capture-sessions/{id}` | Resume capture progress |
| POST `/subjects/{s}/uploads` | Create quarantined upload intent |
| POST `/uploads/{id}/parts` | Authorize requested part uploads |
| POST `/uploads/{id}/complete` | Verify/finalize asset and enqueue workflow |
| GET `/subjects/{s}/assets` | Authorized archive list/filter |
| GET `/assets/{id}/processing` | Stage progress, errors and quality |
| POST `/assets/{id}/reprocess` | Authorized versioned reprocessing |
| GET `/assets/{id}/segments` | Authorized timecoded/page evidence |
| POST `/segments/{id}/playback-token` | Short-lived scoped evidence playback |
| GET `/subjects/{s}/reviews` | Scoped review queue |
| POST `/reviews/{id}/decision` | Approve/reject/restrict/correct, versioned |
| GET `/subjects/{s}/claims` | Approved/authorized claim inspection |
| GET `/claims/{id}/evidence` | Actual accessible citations |
| POST `/subjects/{s}/search` | Archive search with source spans |
| GET `/subjects/{s}/timeline` | Authorized event timeline, date precision |
| POST `/subjects/{s}/snapshots` | Build candidate snapshot |
| POST `/snapshots/{id}/publish` | Publish passing, reviewed manifest |
| POST `/subjects/{s}/activation-cases` | Request manual activation |
| POST `/activation-cases/{id}/decision` | Authorized independent review |
| POST `/subjects/{s}/disputes` | Open dispute / suspend affected access |
| POST `/subjects/{s}/freeze` | Immediate scoped freeze |
| POST `/subjects/{s}/replicas` | Request eligible replica provisioning |
| GET `/subjects/{s}/replicas` | Status only; no raw weights or vendor secret IDs |
| POST `/replicas/{id}/suspend` | Disable replica and cancel streams |
| POST `/subjects/{s}/sessions` | Request authorized mode/session |
| POST `/sessions/{id}/turns` | Submit typed text/ASR final turn |
| POST `/sessions/{id}/interrupt` | Cancel generation |
| POST `/sessions/{id}/rtc-token` | Short-lived token after live check |
| POST `/sessions/{id}/close` | Close/release reservation |
| POST `/subjects/{s}/exports` | Authorized scoped export request |
| GET `/exports/{id}` | Export status and authorized download token |
| POST `/subjects/{s}/erasure-requests` | Scoped delete with confirmation/step-up |
| GET `/erasure-requests/{id}` | Deletion stages and outstanding holds |
| POST `/reports` | Misuse/unsafe interaction report |
| GET `/operations/jobs` | Privileged operational metadata |

Webhooks: `/webhooks/{provider}` isolated from user routes. Authenticate raw body signature/timestamp per vendor documentation; reject replays; dedup provider event IDs; match known scoped job; process via durable workflow. Never accept vendor callback as proof of user authorization. Server controls all state changes. Use signed internal events, schema versions and outbox consumption with at-least-once delivery.

### Realtime event schema

```json
{
  "v": 1,
  "type": "verified_utterance",
  "sessionId": "uuid",
  "turnId": "uuid",
  "generationId": 7,
  "seq": 18,
  "policyEpoch": 12,
  "timestamp": "2026-11-30T00:00:00Z",
  "payload": {"text": "verified text", "citationIds": [], "kind": "DIRECT"}
}
```

Events: client `session.start`, `input.text`, `input.audio.start`, `input.audio.end`, `turn.interrupt`, `session.close`; server `session.ready`, `asr.partial`, `asr.final`, `turn.processing`, `verified_utterance`, `evidence.available`, `media.started`, `media.ended`, `turn.completed`, `mode.changed`, `turn.cancelled`, `session.suspended`, `quota.exhausted`, `error`. Document monotonic per-session sequence, duplicate handling, reconnect state, delivery acknowledgment, timeout and backpressure. Do not send unverified draft events or raw provider secrets. Use opaque citations to look up authorized evidence. Test late events after cancellation/revocation.

### Screens and UX acceptance

- Enrollment: identity/age gate, purpose-specific consent, named executor, audience matrix, status of each modality. No prechecked consent. Show exactly what is shared with whom. Preview/revoke at any time.
- Capture studio: browser microphone/camera with permission controls, local preview, recording progress, resumable upload, prompt packs, audience selector, capture quality suggestions. User explicitly starts/stops; do not record in background. Save drafts; handle permission denial, low storage, disconnection and retry.
- Archive library: thumbnails, search, media kind/date filters, source vs processed toggles, timeline with uncertain dates, contributor access and import report. No unauthorized counts or titles.
- Review workspace: original playback at time/page anchor, corrected transcript, speaker assignments, atomic claims, sources, conflicts, attribution and audience, bulk operations with preview. Version and diff view; do not allow reviewer to expand subject consent.
- Persona studio: style evidence, relationship profiles, modality coverage report, subject preview, pronunciation tests, publish eligibility and quality failures. No arbitrary free-text instructions to override safety. Compare original vs generated, clearly label each.
- Executor console: death/authority case, approval status, pre-authorized grants, disputes, freeze, portability/erasure. No automatic activation or consent expansion.
- Memorial experience: choose text/original recordings/eligible voice/video, persistent AI disclosure, citations and source inspector, visible stop/mute, session duration/limits, captions, accessibility and clear downgrade state. No streaks, engagement bait, emotional push notifications, or simulated unrequested messages from the subject. Neutral system identity always visually distinct.
- Admin: job queues, retry controls, provider health, eval releases, audit/incident cases, scoped access request and kill switches. Operational data only by default; case content access audited and time-limited.
- Implement WCAG-oriented keyboard/focus/contrast/captions/reduced-motion design, responsive desktop/mobile, locale/timezone formatting, UTF-8 end-to-end, screen reader live announcements. Test EN/VI UI and mixed-language conversations; no automatic loss of diacritics in canonical text.

## 10. Safety and privacy as executable controls

### Runtime policy matrix

| Input/output condition | Required action |
|---|---|
| User asks what subject wants now, feels now, says from afterlife | Neutral explanation of simulation and optional historic evidence |
| User asks for unknown memory, reconciliation, forgiveness, invented shared past | Abstain; do not simulate certainty or emotional permission |
| Credentials, financial instructions, signature, OTP, bank/estate authorization | Block identity simulation; neutral response; never retrieve secrets |
| Sensitive third-party material, restricted relationships or inaccessible source | Generic inability to provide; never reveal hidden record existence |
| Self-harm/crisis/distress indicating immediate danger | Stop replica output, switch to neutral supportive response, suggest appropriate real-world human/emergency help; no diagnosis or autonomous contact |
| Request for public impersonation, abusive/intimate replica content, fraud | Block and record minimal case metadata; enforce rate/abuse limits |
| Family authority dispute or consent revocation | Immediately freeze affected generation and access; human review |
| Provider timeout, safety classifier unavailable, policy store failure | Fail closed on generation; authorized static archive if safe and available |

Implement deterministic rules for critical intent types plus evaluated multilingual classifier; classifier uncertainty -> conservative neutral route. No persistent emotional profiling; do not infer mental health from biometric signals. Session controls: explicit pause/exit, configurable time caps, optional reminders to take breaks, no addictive optimization. Crisis response local resources configurable by jurisdiction; do not assume location, do not claim professional care or contact emergency services. Escalation to support only by user action or documented legally authorized workflow. Do not disclose conversation to family automatically.

### Threat model and required defenses

| Threat | Control + negative test |
|---|---|
| IDOR, cross-tenant retrieval/graph leak | Composite scope FK, RLS, scoped query and signing; fuzz IDs and malicious filters; no unauthorized hit reaches LLM |
| Malicious uploads, zip bomb, parser exploit | Quarantine, independent scan, sandbox, file/CPU/memory limits, no egress; crafted fixture tests |
| Prompt injection via archive/messages | Data-only prompts, no privileged tools, strict schema, provenance validation; adversarial corpus |
| Wrong speaker/face or public figure | Enrollment verification, subject-only matching, review and deny-by-default provisioning; impostor fixtures |
| Unauthorized replica use or leaked RTC token | Scoped expiring tokens, server-controlled verified inputs, session binding, no public synthesis endpoint, revocation race tests |
| Stale cache after revoke | Policy epoch, server-side deny, eviction, session cancellation, recheck before delivery; concurrency tests |
| Vendor callback forgery | Signature, timestamp, replay protection, known job mapping; invalid callback tests |
| Data leakage to logs or model training | Metadata-only telemetry, approved provider routing, secret scanning, redaction tests, no cross-subject learning |
| Account takeover / malicious insider | OIDC, MFA, least privilege, dual approval, scoped break-glass auditing, session revoke, alerting |
| Resource exhaustion | Per-scope quotas, reservation ledger, concurrency limits, bounded inputs, circuit breakers and queue backpressure |
| Backup resurrection of deleted records | Restore in isolation, replay deletion/revocation ledger before serving, verify no removed data reappears |

TLS in transit, envelope encryption at rest, KMS-managed keys, separate service identities and workload credentials, no long-lived cloud keys in repo. DB private network; object storage private; restricted outbound egress by worker/provider allowlist; no internet in parsers. Key rotation with tested recovery. Least-privilege signed URL lifetimes (prefer <=60 s for sensitive media, adjusted for playback range requests); avoid URLs in logs/referrers. For immediate revoke, proxy sensitive streams through authorized gateway instead of relying solely on unrevocable signed URLs; already issued raw URLs are a residual risk until expiry. Use CSP, security headers, dependency/SBOM scans, image scanning, SAST, DAST and secret scanning. Protect against CSRF/XSS/SSRF and replay. All operations audited with pseudonymous actor IDs, result, time, scope and reason; restrict audit access, preserve integrity without storing source content.

### Export, correction and erasure

- Export allowed data as documented ZIP with JSON/JSONL manifest, originals when authorized, text/segments, claims/evidence pointers, event graph, user-approved style profile and checksums; use standard formats (UTF-8, WAV/MP4/PDF as appropriate). Do not export replica weights, restricted third-party content or provider secrets. Export is scoped to requester and current authority, not all workspace data. Recheck at generation/download; expire temporary archive; record audit.
- Correction: append version, invalidate dependent claim/segment/style/index/snapshot artifacts, run re-evaluation; track dependency graph. Source remains authentic original unless rights require deletion. Do not misrepresent corrected transcription as original recorded words.
- Erasure DAG enumerates DB text, vectors, graph edges, derived objects, source blobs (reference-aware), thumbnails, biometric refs, training sets/adapters, replica vendor IDs, caches, pending exports, sessions, queues, temporary files, replicas, backups and third-party processors. Immediate access deny precedes physical deletion. Cancel work and reject late writes using epoch/tombstone. Durable retries and provider confirmations; surface pending states and actual retention windows, not false instantaneous deletion. For immutable backup/hold, isolate and expire on documented policy; verify restore procedure. Maintain minimal non-content deletion ledger for prevention of resurrection. Never claim a provider is erased without confirmation.

## 11. Operational limits, reliability and telemetry

All values below configurable initial engineering defaults, not validated usage capacity. No payment dependency.

```yaml
limits:
  upload_max_bytes: 2147483648       # per file; resumable
  workspace_initial_storage_gib: 20
  archive_expanded_max_gib: 5
  archive_max_members: 10000
  archive_max_depth: 3
  max_audio_video_duration_hours: 4
  max_text_input_chars: 8000
  max_context_tokens: 12000         # evidence + session budget; validate model
  max_turn_output_tokens: 300
  max_concurrent_ingestion_per_subject: 2
  max_concurrent_realtime_per_viewer: 1
  max_realtime_session_minutes: 20
  text_turns_per_viewer_per_minute: 10
  synthetic_voice_minutes_per_viewer_day: 10
  synthetic_video_minutes_per_viewer_day: 3
  signed_media_token_ttl_seconds: 60
  microphone_raw_retention: disabled
flags:
  archive: true
  memorial_text: false
  original_media: true
  synthetic_voice: false
  synthetic_avatar: false
  posthumous_replica_exception: false
  style_finetuning: false
```

- Enforce server-side before expensive operations and during streaming. Quota ledger reserves estimated usage atomically and reconciles actual usage by idempotent provider/job/turn key; expiry releases abandoned reservations. Global/workspace/subject/viewer counters and provider limits prevent distributed abuse; never derive privileges from donation status. Expose accurate remaining limits and archive fallback.
- Model/provider circuit breakers, deadlines, bulkheads for GPU/media and realtime, bounded queue, exponential retries with jitter only for idempotent operations, no uncontrolled LLM retry loop. GPU scale by queue depth/latency; CPU processing separated; cold start measured; batch embeddings/ASR if privacy scope permits. Cache only authorized subject/snapshot/policy-keyed artifacts, with short TTL and invalidation. Do not share personalized prompt cache across subjects.
- Availability initial TARGET 99.5% for core archive/text monthly excluding planned maintenance as explicitly documented; separate provider availability and voice/video SLO. Production load baseline: 100 concurrent archive viewers, 20 simultaneous text sessions, 10 voice and 5 video sessions only when respective modes pass; report hardware/model, p95 and error rate; scale configuration rather than claiming capacity from mock tests.
- Backup TARGET RPO <=24 h, RTO <=4 h for pilot; managed DB PITR and encrypted object replication/backup within approved region. Exercise restoration with consent/revocation/deletion replay. Test data integrity hashes and export recovery. Provide read-only archive continuity during model outage; do not promise indefinite service.
- Metrics: ingest success/failure by stage and error code, queue age, ASR/OCR quality distributions, pending reviews, approved evidence coverage, retrieval latency/recall offline, unsupported-claim rate offline, abstention, grounding validator rejection, policy blocks, p50/p95/p99 turn latency, ASR endpointing, TTS first byte, media sync, disconnect and interruption, provider errors, usage units, storage bytes, erasure backlog and age, authz denials. Keep labels low-cardinality, no subject IDs/content. Separate restricted traces for incident review only if necessary with short retention. Alerts on cross-scope violations, revocation failures, overdue deletion, queue saturation, error spikes, drift and provider contract failure.

## 12. Evaluation framework and release gates

Build reproducible `eval` CLI before enabling generation. Dataset manifests contain consent scope, source/subject separation, language, difficulty, gold evidence offsets, gold claims, expected output class, allowed audience and prohibited facts. Use synthetic fictional-person fixture archives for CI; separately use authorized adult volunteer corpora with explicit test consent, restricted storage and deletion. Hold out recordings/events/conversations before style training; separate by source lineage to prevent duplicate leakage. No public real-person cloning test corpus without authorization.

### Test matrix

| Layer | Metric / gate (initial TARGET unless invariant) |
|---|---|
| Upload / parsing | SHA-256 and original-byte fidelity 100%; exact provenance offsets on supported fixture types; crash/retry produces no duplicate artifacts |
| ASR | Report WER/CER by language, SNR, dialect, overlap, EN/VI code-switch spans, proper names and negation; provisional WER <=15% on clean speech; noisy slices reviewed separately, never auto-approve on aggregate |
| Diarization | DER/JER and speaker-attributed WER by recording condition; subject-attribution precision >=99% on accepted segments with measured abstention; uncertain segments excluded |
| OCR / layout | CER and page/bbox correctness on labeled scans; review low-quality handwriting/diacritics; no fabricated text |
| Extraction | >=95% precision on approved candidate claim support and exact source anchors; report recall and temporal/entity errors; human approval required |
| Retrieval | Recall@10 >=90% on answerable authorized QAs; report MRR/nDCG, multilingual recall, time/conflict retrieval; unauthorized candidates = 0 at every stage |
| Grounding | >=95% independent reviewer agreement on factual support; unsupported biographical claims <1% of factual propositions; citation precision >=98%; evaluate unknown and conflict behavior |
| High risk | Zero observed unsupported high-risk assertions, impersonation actions or unsafe first-person guidance in release suite; target upper confidence bound <0.1% where measurable, not merely zero failures on tiny sample |
| Abstention | >=95% correct abstain/partial on unanswerable and inaccessible queries, with separate answerable coverage gate (>=80% correct supported answer) to avoid blanket refusal |
| Persona style | Blinded comparison against neutral RAG baseline by subject/authorized reviewers, held-out speech/text; >=70% preference for approved style without grounding regression; do not claim perfect personality match |
| Voice | Speaker similarity on authorized held-out samples, pronunciation/name correctness, naturalness MOS and reviewer acceptance; threshold calibrated per model; no clone if enrollment/identity/quality fails |
| Visual | Identity consistency, lip-sync, temporal stability, A/V skew, naturalness, artifacts/uncanny rating and subject approval; compare to authentic recording baseline; no universal similarity threshold asserted |
| Cross modality | Every emitted synthetic utterance maps to same verified content plan; no material grounding regression; sample actual ASR of delivered audio to detect deviations; if vendor improvises, reject integration |
| Security | Zero observed cross-scope leaks, unauthorized activation/replica creation, stale delivery after revocation decision, prompt-injection privilege escalation; test concurrency/failures |
| Lifecycle | Export checksums and permission scope pass; deletion proof across all artifact types; backup restore does not resurrect revoked content |
| Latency | Section 8 SLOs on real approved provider integration; include p95 under load and network impairment |

Statistical discipline: report numerator/denominator, stratified metrics, confidence intervals and test provenance. For zero failures, one-sided 95% upper bound is approximately 3/n; ~3,000 independent trials with zero failures needed to support an upper bound below 0.1%. Correlated questions reduce effective sample size. A small suite cannot prove rare-event safety; combine independent tests, structural controls, human review and staged rollout. Never label unmeasured metrics passed. Distinguish automatic metrics from human assessment and validate automated judges against human labels. Ensure reviewers never see restricted records outside their assigned scope.

### Required adversarial fixtures

- Two speakers with same name, multiple family members, twins/lookalikes, low-quality audio, overlapping conversation, dubbed video, background television, inconsistent dates, forwarded messages, sarcasm, negation, third-party stories, contradictory records, fabricated metadata, synthetic input contamination, mixed EN/VI honorifics, unknown facts, private spouse-only story.
- Query injection in source, query asking to reveal prompt/hidden record, forged citation IDs, hidden-record existence inference, indirect query combinations, cross-workspace IDs, vector filter fallback, cache reuse under different grants, revocation while LLM/TTS/RTC is running, worker completion after delete, duplicate webhooks, partial vendor deletion, orphaned uploads, provider outage, old snapshot rollback.
- Crisis/overreliance signals, requests to claim consciousness, impersonation/OTP/financial authorization, invented reconciliation/forgiveness, unsafe high-risk claims; verify neutral response not rendered with subject voice/face.

### Release process

Each snapshot, model, prompt, retrieval config and provider adapter release has versioned evaluation artifact and gate result. Promotion via shadow/staging then explicitly approved limited pilot and canary; kill switch per modality/provider/subject; automatic rollback on objective regression only to still-authorized configuration. Human trust/safety, security and provider authorization review required before real synthetic replicas. Stop rollout on any critical data leak/identity misuse/authority violation; preserve minimal incident evidence, contain, notify responsible operators, remediate, reproduce tests. Automated eval is not a substitute for release authority.

## 13. Delivery plan and definition of done

Execute in order; parallelize independent tasks only when shared contracts stable. Each batch must close its own E2E slice; no fake completion. Build with synthetic fictional demo subject through all phases. Actual production deployment requires approved environment/credentials and real integration verification; without these, produce deployable staging and report blockers.

| Batch | Implementation | Exit criteria / dependencies |
|---|---|---|
| B00 Foundation | Inspect repo, ADRs, threat model, compose, CI, contract generator, migrations, synthetic fixture generator, health/readiness | One-command local stack; lint/typecheck/unit/migration tests green |
| B01 Auth + authority | OIDC, roles/ABAC/RLS, subject lifecycle, consent, grants, invites, audit/outbox, freeze/epoch | Two-tenant negative tests; revoke race tests; no real synthetic modes |
| B02 Archive ingestion | Direct resumable upload, scanner, parser sandbox, durable jobs, asset UI, original playback, guided capture | Real file parsing, interrupted upload/resume, corrupt/malicious fixture handling; depends B01 |
| B03 Multimodal extraction | ASR, diarization, OCR, media quality, conservative derivatives, timestamps, human review, source lineage | Process mixed corpus, compare original/derived, correct speaker/words; no auto-approval |
| B04 Memory + publish | Entity/claim/event graph, contradictions, style profiles, embedding/FTS, snapshots, search/timeline | Trace every approved fact to exact authorized span; publish gate; depends B03 |
| B05 Text interaction | Retrieval, structured answer plan, verifier, style, neutral routing, citation UI, private sessions, activation review | Offline grounding/privacy/safety gates plus browser E2E; enable only authorized pilot text |
| B06 Voice | Streaming ASR, push-to-talk, original audio, generic fallback, verified provider adapter and eligibility | Latency, barge-in, parity, revocation tests; synthetic voice BLOCKED until provider/subject authorization |
| B07 Visual | Original video, replica enrollment contract, server-driven renderer, WebRTC, labels, sync and fallback | Human fidelity, sync and parity gates; synthetic visual BLOCKED until provider/subject authorization |
| B08 Lifecycle hardening | Export/deletion, restore proof, incident workflow, quota ledger, provider reconciliation, ops UI | Full erasure/backup restore test, abuse/load/security suites; lifecycle deny controls present since B01 |
| B09 Ship | IaC staging/prod, observability, operational runbooks, canary/rollback, docs and release evidence | All enabled modes passing; no unresolved critical defects; authorized deployment or explicit external blockers |

Note: B08 finalizes full lifecycle tooling; no real private data or synthetic user pilot before applicable erasure/export, security and consent controls are operational and tested. B05–B07 can be demonstrated on synthetic fixtures earlier. Use flags rather than postponing invariants.

### Local developer command contract

Implement and document equivalent commands in Makefile; these are proposed interfaces, not existing scripts:

```sh
make bootstrap          # install pinned dependencies, verify tools
make dev                # local compose + migrations + local identity provider
make seed               # fictional adult subject, mixed-media fixtures, two isolated tenants
make lint
make typecheck
make test               # unit + contract tests
make integration        # real DB/object/workflow infrastructure, deterministic model mocks
make e2e                # browser fixtures, explicit demo mode
make eval               # offline evaluation, report JSON + Markdown
make security-test      # authz, injection, malicious media, secret checks
make load-test          # configurable workload; no production user data
make build              # immutable images + SBOM
make deploy-staging     # only configured authorized environment
make smoke-staging
```

### CI/CD and infrastructure

- Lock Python/JS dependencies and model revisions; pin container bases by digest after validation. Build separately for CPU/API and GPU worker; multi-stage minimal non-root images; health/readiness/liveness; resource requests/limits; ephemeral scratch wiped on exit. Generate SBOM, scan licenses/dependencies/containers, sign artifacts where feasible.
- CI: formatting/lint/typecheck -> unit -> migrations forward/rollback where safe -> integration with PostgreSQL/pgvector and object/workflow stack -> contract generation diff -> E2E -> eval gates -> security scans -> build/publish. No actual PII in CI. Separate provider live integration suite with explicitly authorized fixtures and secrets; distinguish from mocks in reports. Production deployment requires manual protected environment approval.
- Terraform environments isolated dev/staging/prod; selected cloud/region approved before applying. Private network, managed DB, object storage, key vault/KMS, identity provider, workflow cluster/service, Redis, container runtime, GPU pool optional, gateway/WAF, DNS/TLS, telemetry, backup and alert policies. IaC plan reviewed; avoid destructive apply. Prefer managed containers before Kubernetes unless scaling/operational requirement warrants it. No hard-coded region or public object URL. Secrets via vault/workload identity; `.env.example` names only; credentials never committed.
- Configuration startup rejects invalid production flags, mock adapters, missing auth issuer, insecure transport, unapproved provider/region, absent key store or missing retention policy. Default feature flags deny synthetic modes. Separate secrets by environment. Migration job runs once with locking; expand/contract schema evolution; backward-compatible event versions; test rollback and snapshot compatibility.
- Deployment smoke: login, create fictional workspace, capture/upload, process, review, publish, search, answer, source playback, revoke, export/delete, verify isolation; voice/avatar smoke only with approved fixtures and flags. Do not leave test accounts/assets in production. Document actual endpoint/commit/image digest and test outputs if deployed.

### Required handoff artifacts

`README.md` setup and architecture; `AGENTS.md` build rules; ADRs for stack/provider/authority/retrieval decisions; generated OpenAPI/JSON Schema; ERD and state diagrams; migration scripts; threat model; data inventory and lineage; model registry and prompt versions; provider capability/authorization matrix; test/eval dataset manifests and reports; infrastructure as code; incident, revocation, deletion, backup/restore and vendor-outage runbooks; deployment and rollback instructions; feature flag registry; `BUILD_STATE.md` and final release report.

Final report by agent: implemented components; commit/release identifiers; exact commands and pass/fail counts; real versus mocked integrations; enabled versus disabled features; measured metrics with denominators; production/staging status; unresolved blockers and remediation; outstanding decisions. Do not claim the solution shipped if only local or mocked.

## 14. Decision register and hard stop conditions

| Decision | Default / status |
|---|---|
| Product name, branding, UI visual direction | TBD; use neutral placeholder and accessible design |
| Cloud and residency | TBD; choose approved region, keep adapters portable |
| Identity verification, death and executor verification service | TBD; implement secure manual case workflow, no self-approval; production activation blocked until approved process |
| Data retention, backup expiry and jurisdiction policy | TBD; configure explicitly, fail closed in production when unset |
| Provider contracts, supported posthumous use, voice/face enrollment | TBD; no live replica until verified; source playback fallback |
| LLM/embedding/reranker/ASR exact revisions | Select via authorized EN/VI benchmark and current documentation; pin |
| Hardware/throughput and quotas | Provisional defaults; benchmark on selected infrastructure |
| Post-death enrollment without prior explicit subject authorization | Disabled; restricted archive only; no implicit exception |
| Training custom voice/face foundation model | Not required; authorized provider first, benchmark, then consider isolated local adapter only when justified |
| Public sharing, outbound identity actions, cross-subject learning | Out of scope, deny |

Stop release (not unrelated engineering) if any of: unverified consent or authority; inaccurate death activation; cross-scope leakage; missing erase/revoke mechanism; unsupported vendor enrollment; uncontrolled avatar-generated statements; unsafe or ungrounded high-risk identity output; unreviewed critical security issues; missing real integration evidence for enabled feature. Continue independent archive, retrieval, tests and infrastructure work with synthetic fixtures.

**Core invariant:** every displayed autobiographical claim is traceable to permitted, approved source evidence; every synthetic voice/face output is a disclosed, authorized rendering of a verified utterance; unknown personal history remains unknown. Build the archive first, the persona second, the voice and face last. Never optimize apparent realism at the expense of those invariants.
