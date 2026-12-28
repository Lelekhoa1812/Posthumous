# ADR 0106: Follow-ups after Start again belong to this visit

Status: accepted (2026-12-28)

## Context

Start again keeps earlier lines on screen behind a New conversation divider (ADR 0063). Opening starters already return because this visit is empty. The last answered line was still taken from those earlier lines, so follow-up chips, the silence nudge, the break offer, and Ask again after an unavailable answer could still come from the ended conversation. Hands-free could also say the microphone was getting ready while the new session was still opening.

## Decision

The last answered line used for follow-ups is the last answered line from this visit. Earlier lines stay on screen and do not supply chips, a silence nudge, a break offer, or Ask again. While Start again is reopening and there is no session yet, the hands-free indicator stays off.

## Consequences

- After Start again, the listener sees the opening starters without follow-ups from the ended conversation.
- Hands-free does not say it is starting before the new session exists.
- This is a talk-room change. It does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
