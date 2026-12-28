# ADR 0164: Speculative prefetch waits during restore

Status: accepted (2026-12-29)

## Context

Hands-free speech waits while a restore lookup recovers the previous answer. The spoken words stay in the composer and are not sent. Speculative prefetch could still fire on a pause during that wait, spending an embed and a plan call for a question that will not be asked yet.

## Decision

Speculative prefetch does not start while a restore lookup is in flight. An in-flight prefetch is cancelled when the lookup starts.

## Consequences

- Restore recovery does not compete with a prefetch for a question that is waiting.
- Hands-free capture still stays on, so spoken words can be kept.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
