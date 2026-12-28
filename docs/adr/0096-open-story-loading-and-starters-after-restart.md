# ADR 0096: Say when more of a cited story is opening, and show starters again after Start again

Status: accepted (2026-12-28)

## Context

After ADR 0095, “Open this story” still fetched more of the cited unit with no loading copy, so a slow second fetch looked idle. After Start again, earlier lines stayed on screen behind a New conversation divider, and the opening starters stayed hidden because the transcript was no longer empty.

## Decision

While more of the cited story is loading, the sheet says it is opening. After Start again, if this visit has not asked yet, the opening starters and last-visit questions show again above the earlier lines.

## Consequences

- A slow open of more of the cited story is said, not left silent.
- A new conversation can start from the same opening questions while earlier lines remain readable.
- Production is not deployed while the live site returns HTTP 402. Browser verification of the talk room was not run.
