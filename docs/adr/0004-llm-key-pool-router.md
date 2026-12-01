# ADR 0004: Hand-written key-pool router (Prophet port), not AI Gateway

- Status: Accepted (2026-12-01)
- Spec: BUILD.md §2, §7, §8; research: `docs/research/prophet-router-port.md`, `docs/research/ai-architecture.md` §2

## Context

The owner supplies many free-tier keys per provider (NVIDIA NIM, Gemini, Matilda, OpenRouter, plus single keys for others). Prophet already solves rotating these keys: per-(key, model) cooldowns, key retirement, model demotion that reorders but never deletes, sliding-window pacing, dispatch caps, schema reshaping and failover before the first visible token.

## Decision

- `packages/router` ports Prophet's transport semantics to TypeScript. Health state lives in Upstash Redis so every Fluid instance shares it. Acquire is one Lua script; if it fails, no request is sent.
- Key material is never stored in Redis or telemetry. The fingerprint is the first 12 hex characters of SHA-256 of the key.
- AI SDK 7 is the HTTP and schema client under the pool where it exposes enough status detail; the router owns retries (`maxRetries: 0`).
- AI Gateway is not on the dispatch path. It does not model per-key cooldowns, OpenRouter's shared daily quota or "fail over only before a visible sentence", and several bases (Matilda, FreeRouter, NIM) are not Gateway providers. Revisit only as an accounting sidecar.
- `eve`, `ToolLoopAgent` and other tool-using agents are not used. BUILD.md §7 forbids privileged autonomous agents on subject data; every model call is one bounded task with no tools.

## Consequences

- Hot-path roles (safety, planner, verifier) use short chains and one dispatch per stage budget. Ingestion uses the full caps.
- Embeddings use one pinned model and dimension. There is no silent fallback into another vector space.
