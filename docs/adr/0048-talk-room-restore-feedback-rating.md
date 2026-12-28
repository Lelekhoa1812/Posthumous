# ADR 0048: A restored reply keeps its earlier rating

Status: accepted (2026-12-28)

## Context

After a reload, the Listening room restored committed replies and showed the feedback chips again. A listener who had already rated a reply could rate it a second time, and the thanks from the first rating were gone.

## Decision

Opening a reused session reads the listener's own `turn_feedback` rows under `withActor`. A restored turn may carry `rating` of `HELPFUL` or `NOT_RIGHT`. The room then shows the thanks instead of the chips. The rating is not the question or the answer.

## Consequences

- The read uses the existing row-level policy: a viewer sees only their own ratings. No new write path, and no `policy_epoch` bump.
- The Kysely table types now include `turn_feedback`, which already existed in migrations.
- Production is not deployed while the live site returns HTTP 402.
- This does not alter the answer pipeline.
