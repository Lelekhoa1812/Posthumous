# ADR 0014: Neon project moves to Singapore after the free-plan transfer cap

- Status: Accepted (owner request, 2026-12-16).
- Related: `docs/ops/db-egress.md`, `BUILD_STATE.md` T53.

## Context

The first Neon project (`round-union-88206995`, AWS us-east-2) used its 5 GB monthly network-transfer allowance (5.52 GB since 2026-12-01) and was paused with every branch until 2027-01-01. Storage was 0.41 GB. A first substitute in Sydney had no object storage, because Neon Object Storage is offered only in US East (Ohio), US East (N. Virginia), Frankfurt and Singapore.

## Decision

- One new project `posthumous` (`calm-queen-09735299`) in AWS Singapore with Postgres 18, Neon Auth and an object-storage bucket `posthumousfiles`. Branches: `production` (default) and `test`, both migrated through 0055.
- Vercel function region moves from `cle1` to `sin1` so database round trips stay short.
- Preview keeps using the production Postgres (the 2026-12-14 owner choice, unchanged).
- The Sydney project `posthumous-sub` is unused.

## Consequences

- The new production database is empty and the new Neon Auth project has no users. Data in the old project is unreachable until it unpauses.
- Upstash (us-east-2) and Atlas are now cross-region from the function. Move Upstash to Singapore if lease calls show in turn latency.
- The egress fixes in `docs/ops/db-egress.md` apply on any plan. Keep checking the Neon network-transfer metric.
