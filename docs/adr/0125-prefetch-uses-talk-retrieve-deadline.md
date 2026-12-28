# ADR 0125: Prefetch retrieval uses the talk retrieve deadline

Status: accepted (2026-12-29)

## Context

T181 let a two-part hop use the turn retrieve deadline. Pause prefetch still called `retrieve()` without that deadline. On Vercel the live hop stays 1,500 ms either way. Off Vercel the turn retrieve allowance is 8,000 ms, so a turn could hop while the warm pack still used the 1,500 ms cap.

## Decision

Prefetch passes the same talk retrieve deadline into retrieval that the turn already uses. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A warm two-part pack can hop under the same retrieve deadline as the turn that will reuse it.
- Live production hop timing stays on the 1,500 ms retrieve deadline.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
