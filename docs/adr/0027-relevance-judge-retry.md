# ADR 0027: Retry the relevance judge once when it returns no verdict

Status: accepted (2026-12-28)

## Context

A plan from a non-Gemini model is fail-closed: if the relevance judge returns no verdict, every verified line is dropped and the turn abstains. Pair 54 traces showed answerable Vietnamese items whose gold lines were already in the pack and whose planner had produced those lines, then abstained at relevance because the judge hit its deadline. The turn already retries the judge after a replan. It did not retry a missed first check.

Loosening fail-closed to a topic-word fallback was rejected: that path previously kept off-question hedge lines.

## Decision

When the first relevance check returns no verdicts and there is at least one verified line, the turn asks the judge once more on the same lines, with the same deadline. If the retry returns verdicts, those verdicts are applied as usual. If the retry also returns no verdicts, fail-closed still drops the lines. Empty `states` still forces a line to unrelated. Compose checks are unchanged.

## Consequences

- A single missed judge call no longer throws away a verified cited line.
- A turn that misses the judge twice still abstains with the search-failed wording, not a stories-gap line.
- Worst-case wait grows by one relevance deadline (8 s live) only on the miss path.
- Production is not deployed while the live site returns HTTP 402. A side-by-side Vietnamese eval against live `433e387` is still required before deploy.
