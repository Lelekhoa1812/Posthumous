# ADR 0001: TypeScript on Vercel instead of the Python/Kubernetes reference stack

- Status: Accepted (2026-12-01)
- Spec: BUILD.md §2 "Stack defaults" (SHOULD), §13 CI/CD

## Context

BUILD.md proposes FastAPI, Temporal, containers and Terraform. The owner directs deployment on Vercel and supplies managed free-tier services: Neon Postgres (us-east-2), Neon object storage, Upstash Redis and MongoDB Atlas. The Prophet router that this project ports is Python, but Vercel's first-class runtime for a Next.js control plane is Node.js.

## Decision

- One Next.js 16 App Router application (`apps/web`) is the control plane: pages, Route Handlers and server actions.
- Durable multi-step work (ingestion, publish, export, erasure) uses the Workflow SDK (`workflow` 5.x) on Vercel Workflows. A conversation turn is not a workflow; it is a typed state machine in a Route Handler.
- Data access uses Kysely over `pg` with interactive transactions. Raw SQL migrations are the schema source of truth, because RLS policies and security-definer functions are SQL.
- Shared packages: `db`, `router`, `contracts`, `core`, `storage`, `telemetry`, `evaluation`.
- Functions are pinned to `cle1` (Cleveland), the Vercel region inside AWS us-east-2, next to every data service. There is one region and no failover region.
- There is no Terraform. Infrastructure is managed services configured by idempotent scripts (`configureBucket`, migrations) and the Vercel project settings, recorded in `docs/runbooks/`.

## Consequences

- Work that does not fit a Fluid function (malware scanning, ffmpeg transcode, diarisation, archive expansion over memory limits) needs an external worker. Until that worker exists these steps are BLOCKED and assets stay `QUARANTINED`, which fails closed.
- The Hobby plan limits functions to 300 s and one region. Long steps are split into workflow steps that each fit inside 300 s.
- Equivalent tests replace the reference stack's: migration checksum tests, two-tenant RLS suites on an isolated Neon branch, and router behaviour tests ported from Prophet.
