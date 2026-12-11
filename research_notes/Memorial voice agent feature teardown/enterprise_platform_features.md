# Enterprise-grade operational features of conversational voice agent platforms (2025-2026)

Method note: findings come from official docs fetched or surfaced by search on 2026-12-10. Items marked UNVERIFIED rest on vendor marketing, third-party comparisons or forum posts. Turn-taking, VAD, endpointing and interruption mechanics are out of scope. Deepgram, Bland, Synthflow, Hume and Pipecat Cloud were covered more thinly than LiveKit, Vapi, Retell and ElevenLabs (tool budget).

## 1. Analytics and conversation quality dashboards (metrics, replay, retention)

### Takeaway
LiveKit Cloud has the most relevant model for a content-free design: numeric per-turn and per-stage metrics are separate from transcripts and audio, and recording is switchable per session. Vapi's zero data retention (ZDR) keeps cost, latency and usage metadata while dropping content. ElevenLabs' zero retention mode (ZRM) forces retrieval through post-call webhooks. Published retention defaults vary widely (LiveKit 30 days; Retell 1 day to 2 years configurable; Synthflow optional 30-day auto-delete).

### Cited Findings
**LiveKit Agents / LiveKit Cloud**
- Agent insights tab aligns transcripts, traces, logs, metrics and audio on one per-session timeline; project, agent and session level charts cover latency, usage and connection latency; up to 25 agents can be compared side by side. Metrics tab summarises conversation flow, pipeline stage timings, model and token usage — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)
- Traces break a session into spans (turns, STT-LLM-TTS steps, tool calls); runtime logs default to `info`; traces and logs stream live, transcripts and audio upload after session end — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)
- Audio is recorded on separate user and agent channels, post noise cancellation; sessions can be downloaded as a ZIP (JSON traces, logs, metrics, chat history plus OGG audio) — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)
- Retention: data deleted 30 days after session end by default; Download data keeps it longer — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)
- Per-session control: `record` parameter on `AgentSession.start()` (example `record={"audio": False}`); project-level Agent observability setting governs all sessions — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/). A second fetch of the data-hooks page did not document the `record` parameter and pointed to a Session recording options page — [LiveKit data hooks](https://docs.livekit.io/deploy/observability/data/) (minor conflict; confirm on the recording options page)
- Only project Admins can read Agent insights; share links do not extend access; data region fixed at project creation (EU region keeps data in EU); PII redaction is off by default, free, and strips PII from transcripts, audio and telemetry before storage; LiveKit Inference models run with zero data retention on every plan — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)
- Insights need LiveKit Cloud media servers (not self-hosted media servers); Python SDK 1.3.0+ or Node 1.0.18+ — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)
- Numeric data hooks in the SDK: per-plugin `metrics_collected` (STT/LLM/TTS/VAD latency and usage), `ChatMessage.metrics` per-turn latency breakdown, `session_usage_updated`/`session.usage` for token and duration totals; examples of metric fields: `ttft`, `completion_tokens`, `audio_duration`, `num_interruptions`; session report (`ctx.make_session_report()` in `on_session_end`) includes ids, conversation history, events and config, and works self-hosted. Docs do not state whether any metric field carries message content — [LiveKit data hooks](https://docs.livekit.io/deploy/observability/data/)
- OpenTelemetry trace export to backends such as Langfuse; runtime logs cover the deployment service, not individual sessions — [LiveKit metrics overview](https://docs.livekit.io/agents/build/metrics/)

**Vapi**
- Boards: drag-and-drop custom analytics dashboards with a formula editor (Math.js) for calculated metrics such as success rate; Boards CRUD API and a default metrics overview board — [Vapi Boards](https://docs.vapi.ai/observability/boards-quickstart)
- Post-call analysis: `analysisPlan` still works; new setups should use structured outputs; scorecards attach metrics each referencing a numeric or boolean structured output, stored at `call.artifact.scorecards[scorecardId]` — [Vapi call analysis](https://docs.vapi.ai/assistants/call-analysis), [Scorecard quickstart](https://docs.vapi.ai/observability/scorecard-quickstart)
- ZDR (org-wide): no recordings, transcripts, messages, summaries, detailed logs or (by default) structured outputs retained; call history plus cost, latency, billing and usage metadata still stored; recording URLs blanked; content must be captured from the `end-of-call-report` webhook or your own bucket — [Vapi ZDR](https://docs.vapi.ai/security-and-privacy/zero-data-retention)
- Default behaviour records calls and stores logs and transcripts; HIPAA mode (org-wide, paid add-on, BAA) stores in private bucket and is mutually exclusive with ZDR — [Vapi HIPAA](https://docs.vapi.ai/security-and-privacy/hipaa)

**Retell**
- Performance analytics dashboard announced Feb 2025 (described as "Mixpanel for AI voice agents"); call latency retrievable via API (`call.latency`) and per-agent estimated latency view — [Retell changelog](https://www.retellai.com/changelog/performance-analytics-cf-testing-and-more), [Retell latency docs](https://docs.retellai.com/reliability/check-estimated-latency)
- Data retention configurable per agent from 1 day to 2 years for transcripts, recordings and logs; three storage options: store everything, exclude PII, basic attributes only — [Retell compliance](https://docs.retellai.com/general/compliance.md)

**ElevenLabs Agents**
- Success evaluation criteria return success, failure or unknown plus rationale against the transcript; data collection extracts structured fields — [ElevenLabs success evaluation](https://elevenlabs.io/docs/conversational-ai/customization/agent-analysis/success-evaluation), [agent analysis](https://elevenlabs.io/docs/eleven-agents/customization/agent-analysis)
- Per-agent Zero Retention Mode: no call recordings, no post-call transcripts or metadata containing PII; post-call webhooks are the only way to get call information; may impair ElevenLabs debugging; ZRM is enterprise-only; Realtime model limited to Eleven Realtime v1 Max in US/EU — [ElevenLabs ZRM](https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm.md)

**Hume EVI**
- Chat history (transcript) and voice recording storage can be turned off; metadata such as API usage still stored; a Hume page says retention is on by default and data may be used for training unless opted out, while an older API data usage policy says customer data is not used for training (conflict) — [Hume privacy via search](https://dev.hume.ai/docs/resources/privacy) (the fetched page of that URL was about a different API, so this rests on search-result text; UNVERIFIED), [Hume API data usage policy](https://www.hume.ai/api-data-usage-policy)

**Deepgram**
- Model Improvement Program is default-on; opt out per request with `mip_opt_out=true` (in the Settings message for Voice Agent); account-wide enforcement available on request; opted-out requests are not retained — [Deepgram data privacy](https://developers.deepgram.com/docs/data-privacy-compliance), [MIP](https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program)

**Pipecat Cloud**
- Dashboard, CLI and API expose sessions, per-session CPU and memory metrics and agent logs; no conversation-quality dashboards documented; self-hosted region sends logs to your own store — [Pipecat Cloud intro](https://docs.pipecat.ai/pipecat-cloud/introduction)

**Synthflow**
- Per-agent toggles: Save recordings, Save transcripts (off removes transcript data from logs, analytics and post-call webhooks), 30-day auto-delete of transcripts, recordings and caller IDs, PII redaction (names, emails, phones, addresses, card data, SSNs; one-way, new calls only, not guaranteed, live audio unaffected, blocks extraction of redacted fields) — [Synthflow security](https://docs.synthflow.ai/security-and-compliance)

**Bland**
- Retention described as "not published" with zero-retention processing available, per a third-party comparison; UNVERIFIED — [Telnyx comparison](https://telnyx.com/ai-agents/soc-2-compliance)

### Inferences
- A content-free design maps cleanly onto the LiveKit/Vapi pattern: store only numeric timings, token counts, interruption counts, outcome enums and cost, and treat transcript and audio as ephemeral or user-held. Vapi ZDR's retained set (history, cost, latency, billing, usage) is a useful template for a "content-free allow-list".
- No vendor publishes latency percentile (p50/p95) dashboards in the pages found; those would need to be computed from per-turn metrics.
- Vapi ZDR and ElevenLabs ZRM both push content retrieval to webhooks, which means the customer, not the platform, becomes the audit and replay store.

### Gaps
- Containment rate, sentiment dashboards and interruption-rate dashboards were not confirmed in any vendor's own docs in this pass (ElevenLabs Experiments mention containment and CSAT, see section 2).
- Hume, Bland and Deepgram Voice Agent analytics dashboards not researched.
- Whether LiveKit metric fields are content-free was not stated by the docs.

## 2. Evaluation and testing (simulation, judges, regression, A/B, versioning)

### Takeaway
ElevenLabs is the most complete: simulation, next-reply and tool-call tests, repeat runs with pass-rate thresholds, CLI/API for CI, plus versioning with traffic-split branches and an Experiments feature. Vapi has evals (exact, regex, AI judge) and simulations but no native suite or scheduler. Retell has simulation and batch testing. LiveKit offers text-first unit tests plus Agent Simulations.

### Cited Findings
- ElevenLabs test types: Simulation (multi-turn, max turns 1-50, default 5, tool mocking, dynamic variables), Next Reply (LLM evaluator vs criteria and examples), Tool Call (exact, regex or LLM parameter checks), and "create test from this conversation"; runnable from dashboard, CLI (`elevenlabs agents test <agent-id>`) and API — [ElevenLabs agent testing](https://elevenlabs.io/docs/eleven-agents/customization/agent-testing.md)
- ElevenLabs probabilistic testing: `repeat_count` 2-20; pass-rate badge green at 100%, amber at 80%+, red below; failures bucketed by reason; system and workflow tools never mocked — [ElevenLabs agent testing](https://elevenlabs.io/docs/eleven-agents/customization/agent-testing.md)
- ElevenLabs legacy simulate-conversations endpoints are deprecated in favour of the Simulation test type — [ElevenLabs simulate conversation](https://elevenlabs.io/docs/eleven-agents/guides/simulate-conversation)
- ElevenLabs versioning: isolated branches, traffic split by percentage that must total 100%, deterministic routing by conversation ID, cannot be disabled once enabled, branch with traffic cannot be archived; Experiments built on versioning measure CSAT, containment rate, conversion and average handling time — [ElevenLabs versioning](https://elevenlabs.io/docs/eleven-agents/operate/versioning), [Experiments](https://elevenlabs.io/docs/eleven-agents/operate/experiments)
- Vapi Evals: type `chat.mockConversation`, text/model layer only (not ASR, audio or turn-taking); judges exact, regex, AI (OpenAI, Anthropic, Google, Groq, custom endpoint; binary pass/fail recommended); `continuePlan` with `exitOnFailureEnabled`; runs are async, poll to `ended`; evals saved individually, no native suite or scheduling, CI/CD via your own automation; deleting an eval keeps run history — [Vapi evals quickstart](https://docs.vapi.ai/observability/evals-quickstart)
- Vapi also exposes Simulation scenarios and runs APIs — [Vapi simulation scenarios](https://docs.vapi.ai/api-reference/simulation-scenarios/scenario-controller-find-one.md), [simulation runs](https://docs.vapi.ai/api-reference/simulation-runs/simulation-run-controller-find-one.md)
- Retell: simulation testing without manual typing and batch simulation; finished batch shows overview with AI summary of why runs failed; separate load-testing guidance — [Retell changelog](https://www.retellai.com/changelog/performance-analytics-cf-testing-and-more), [Retell run tests](https://docs.retellai.com/test/run-tests), [Retell load testing](https://www.retellai.com/blog/voice-agent-load-testing)
- LiveKit: Agent Console, CLI Agent Debugger, pytest/Vitest unit tests (messages, tool calls, handoffs); Agent Simulations for multi-turn flow, memory, misuse resistance, text by default and audio optional; listed test areas include grounding (no hallucination) and misuse resistance — [LiveKit testing](https://docs.livekit.io/agents/start/testing/)
- Pipecat docs list an evals platform integration (Cekura) — [Pipecat Cekura](https://docs.pipecat.ai/pipecat/evals/platforms/cekura.md) (title only seen in search; UNVERIFIED details)

### Inferences
- For a small team: LiveKit/ElevenLabs-style text-mode regression suites with LLM judge checks on grounding and refusals are cheap and content-free to log (store pass/fail and reason codes, not transcripts).
- Dedicated red-team or safety-eval products were not found in any vendor's docs; teams build these as simulation scenarios.
- Prompt versioning with percentage canary exists natively only at ElevenLabs in this set.

### Gaps
- Prompt versioning and staged rollout for LiveKit, Vapi, Retell, Hume, Bland, Synthflow not confirmed.
- Retell simulation and Synthflow testing details not fetched (Retell docs page for LLM simulation returned 404 on first path). A Retell-authored page claims Synthflow lacks post-call analytics and simulation testing; this is competitor marketing, UNVERIFIED — [Retell vs Synthflow](https://www.retellai.com/comparisons/retell-vs-synthflow)

## 3. Governance (audit logs, retention, consent, PII, RBAC, SSO, review queues, handoff)

### Takeaway
Retention and PII controls are well documented; audit logs, SSO, RBAC and human review queues are mostly undocumented in public pages and sit behind enterprise contracts. Compliance claims: SOC 2 widely claimed, HIPAA via BAA on higher tiers.

### Cited Findings
- LiveKit: SOC 2 Type II (Security, Availability, Confidentiality) active, report under NDA via Trust Center; HIPAA BAA on request for Scale and Enterprise; an older community post claims reports not public (conflict, newer page preferred) — [LiveKit security overview](https://livekit.com/security/overview), [LiveKit DR/compliance thread](https://community.livekit.io/t/hosted-livekit-cloud-disaster-recovery-business-continuity-compliance-documentation/1688)
- LiveKit access: Agent insights readable by project Admins only; session sharing with LiveKit support from Ship plan up — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)
- Vapi HIPAA mode: org-wide, paid add-on on Usage-only or Success Package, needs BAA, cannot be enabled via API, rejects non-compliant providers; PHI only via `/call`; recording consent depends on a configured consent plan; SOC 2, GDPR, SSO, RBAC and audit logs not on that page, which refers to security.vapi.ai — [Vapi HIPAA](https://docs.vapi.ai/security-and-privacy/hipaa), [Vapi ZDR](https://docs.vapi.ai/security-and-privacy/zero-data-retention)
- Retell: SOC 2 Type 1 and 2, HIPAA with free BAA, GDPR via DPA but no EU service operation, retention 1 day to 2 years per agent, ZDR agreements with LLM/ASR/TTS subprocessors, no training on data for MSA enterprise customers, erasure by account deletion then support email; consent, audit logs, SSO, RBAC not covered on the page — [Retell compliance](https://docs.retellai.com/general/compliance.md)
- Retell transfer: cold, warm and agentic warm transfer; phone calls only, not web calls; failed transfer can route elsewhere (third-party blog, UNVERIFIED) — [Retell transfer call](https://docs.retellai.com/build/single-multi-prompt/transfer-call), [Retell warm transfer blog](https://www.retellai.com/blog/effortless-handoffs-with-retell-ais-warm-transfer-feature)
- ElevenLabs: ZRM enterprise-only per-agent or workspace-wide; workspace groups endpoint exposes members, permissions and usage limits; SSO listed under Enterprise by a third party; no audit log docs found — [ElevenLabs ZRM](https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm.md), [ElevenLabs changelog](https://elevenlabs.io/docs/changelog/index), [KrispCall summary](https://krispcall.com/general/elevenlabs-pricing/) (third party)
- Deepgram: SOC 2 Type 1 and 2 (report on request), claims HIPAA, PCI DSS, GDPR, CCPA; BAA availability and tier differ by source — [Deepgram trust](https://developers.deepgram.com/trust-security/), [Deepgram data privacy](https://developers.deepgram.com/docs/data-privacy-compliance)
- Pipecat Cloud: HIPAA via help@daily.co and BAA covering Daily WebRTC and transcription; Daily blog says Pipecat Cloud SOC 2 is on the roadmap while WebRTC infrastructure is SOC 2 (a third-party review claims Type 2; first-party preferred); enterprise self-hosted Kubernetes keeps secrets and logs in your VPC — [Pipecat HIPAA](https://docs.pipecat.ai/pipecat-cloud/security/hipaa.md), [Daily GA blog](https://www.daily.co/blog/pipecat-cloud-is-now-generally-available/), [Pipecat Cloud intro](https://docs.pipecat.ai/pipecat-cloud/introduction)
- Bland: SOC 2 Type I and II listed on trust portal (latest audit Oct 2025), BAA on Enterprise, DPA available, EU residency Enterprise only (third-party claim) — [Bland trust portal](https://trust.platform.delve.co/blandai), [Bland AI information](https://www.bland.ai/ai-information), [Bland compliance blog](https://www.bland.ai/blog/best-rated-voice-ai-for-compliance)
- Synthflow: claims SOC 2 Type 2, ISO 27001, GDPR, HIPAA (self-attested per trust center), PCI DSS v4.0.1; US or EU region at workspace creation; 2024 changelog describes SOC 2 and HIPAA — [Synthflow compliance checklist](https://synthflow.ai/blog/enterprise-voice-ai-compliance-checklist), [Synthflow changelog](https://feedback.synthflow.ai/changelog/big-updates-soc-2-and-hipaa-compliance-azure-openai-service), [Telnyx comparison](https://telnyx.com/ai-agents/soc-2-compliance)
- Hume: says HIPAA compliant, BAA via legal@hume.ai (search-result text) — [Hume privacy](https://dev.hume.ai/docs/resources/privacy) UNVERIFIED

### Inferences
- PII redaction before storage exists at LiveKit (free, off by default) and Synthflow (one-way, no accuracy guarantee); redaction is not a substitute for a never-store-content rule.
- Flagging a wrong answer and human review queues: only ElevenLabs "create test from this conversation" came close; no vendor review-queue feature was found.

### Gaps
- Audit logs, SSO and RBAC specifics for Vapi, Retell, Hume, Bland, Deepgram, LiveKit not found in official docs.
- Recording-disclosure or consent-management features beyond Vapi's consent plan mention not found.
- Human review queues and wrong-answer flagging: none found.

## 4. Reliability (fallback, degraded modes, status pages, SLAs, limits, budgets)

### Takeaway
Provider fallback is documented at Vapi (voice, transcriber, same-provider model) and ElevenLabs (LLM cascade); both have field reports of fallback not triggering, so failure injection testing is needed. Published SLAs are thin: LiveKit docs claim 99.99% but contract terms are not public.

### Cited Findings
- Vapi fallbacks: ordered voice fallbacks (`voice.fallbackPlan.voices`), transcriber auto or manual fallback, `fallbackModels` limited to same provider and only `OpenAIModel` and `AnthropicBedrockModel`; some provider connection failures can end the call before fallback; fallback voice kept across squad handoffs (30 Nov 2026 note) — [Vapi voice fallback](https://docs.vapi.ai/voice-fallback-plan), [transcriber fallback](https://docs.vapi.ai/customization/transcriber-fallback-plan), [model fallback](https://docs.vapi.ai/customization/model-fallback-plan), [Vapi 2026-11-30](https://docs.vapi.ai/whats-new/2026/11/30)
- Forum reports of fallbacks not triggering (silence for callers; Deepgram outage case) — [Vapi support thread](https://support.vapi.ai/t/33176636/fallback-number-and-fallback-transcriber-failed-to-kick-in) (user reports, not official)
- ElevenLabs: default backup LLM cascade leads with Gemini 3.5 Flash models for new agents; fix for mid-turn LLM fallback repeating replies — [ElevenLabs changelog](https://elevenlabs.io/docs/changelog/index)
- ElevenLabs concurrency: burst pricing above plan cap, rejection above burst ceiling per a competitor (Deepgram) article; Pro concurrency figures conflict (20 vs 30) across third parties — [Deepgram on ElevenLabs limits](https://deepgram.com/blog/elevenlabs-production-limits-concurrency-credits-compliance), [KrispCall](https://krispcall.com/general/elevenlabs-pricing/) UNVERIFIED
- LiveKit Cloud: concurrent agent sessions 5 (Build), 20 (Ship), up to 600 (Scale, starting 50), custom (Enterprise); capacity can be pre-allocated for load tests; docs state 99.99% uptime but legal page defers to a status page and Enterprise "Support SLA" terms unpublished — [LiveKit quotas](https://docs.livekit.io/deploy/admin/quotas-and-limits/), [LiveKit legal](https://livekit.com/legal), [LiveKit pricing](https://livekit.com/pricing.md)
- Pipecat Cloud: scale from zero with `min_agents` and `max_agents`; regions US, UK, Europe, India; no Pipecat Cloud SLA found (Daily homepage cites 99.99% for its platform) — [Pipecat Cloud intro](https://docs.pipecat.ai/pipecat-cloud/introduction), [Daily](https://www.daily.co)
- Deepgram: Voice Agent API supports multiple STT, TTS and LLM providers; no SLA or failover details found — [Deepgram trust](https://developers.deepgram.com/trust-security/)
- Pipecat enterprise support tiers priced about $5,000 per month (standard) and $5,500 (healthcare with HIPAA) on an AWS Marketplace listing — [AWS Marketplace](https://aws.amazon.com/marketplace/pp/prodview-2uq3wv62gyldg) (listing seen only in search results; UNVERIFIED)

### Inferences
- Budget caps and abuse controls were not found as documented per-session features at any vendor; a memorial agent should implement per-user token and minute caps and a spoken "degraded mode" message in its own server code.
- Because vendor fallbacks can silently fail, a content-free health counter (fallback_invoked, provider_error_code) per session is worth emitting.

### Gaps
- Status page URLs, SLA credit terms, rate limit numbers (Vapi, Retell, Hume, Bland, Synthflow), budget cap features and spoken-error behaviour on ASR/LLM/TTS failure not confirmed.

## 5. Channels and packaging (widget, SDKs, mobile, PWA, telephony, webhooks)

### Takeaway
Only a little was confirmed in this pass. Telephony and transfer are documented at Retell; Pipecat Cloud supports Daily WebRTC, WebSocket and telephony transports; LiveKit has SDK/data-hook coverage. Widget, mobile SDK and PWA support were not verified.

### Cited Findings
- Pipecat Cloud session transports: Daily WebRTC, WebSocket, telephony — [Pipecat Cloud intro](https://docs.pipecat.ai/pipecat-cloud/introduction)
- ElevenLabs ships SDKs including a Swift SDK v4 per its changelog; ZRM page notes restrictions for WhatsApp messaging, outbound campaigns and Genesys handoff — [ElevenLabs changelog](https://elevenlabs.io/changelog), [ElevenLabs ZRM](https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm.md)
- Retell transfer works on phone calls only, with Retell or imported numbers; Telnyx numbers support caller ID only via cold transfer (SIP REFER) — [Retell transfer call](https://docs.retellai.com/build/single-multi-prompt/transfer-call)
- Webhooks: Vapi `end-of-call-report` server message; ElevenLabs post-call webhooks; Synthflow post-call webhooks — [Vapi ZDR](https://docs.vapi.ai/security-and-privacy/zero-data-retention), [ElevenLabs ZRM](https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm.md), [Synthflow security](https://docs.synthflow.ai/security-and-compliance)
- LiveKit Agents SDK in Python and Node.js — [LiveKit insights](https://docs.livekit.io/deploy/observability/insights/)

### Inferences
- Web-call (non-telephony) transfer is unsupported at Retell, so a browser-first memorial agent would need its own handoff UI.

### Gaps
- Embeddable widget, mobile SDKs, PWA support, SIP trunk details for Vapi, Hume, Bland, Synthflow, Deepgram not researched. Hume, Bland and Synthflow feature depth is thin.
