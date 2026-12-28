# ADR 0140: Keep a typed follow-up and announce a restored answer

Status: accepted (2026-12-29)

## Context

The composer stays editable while a question is waiting. A failed turn already leaves a follow-up the listener typed (ADR 0046). A streamed answer announces that the answer is ready (ADR 0035). Drop restore cleared the draft and did not announce ready.

## Decision

A successful drop restore leaves the current composer draft in place and announces the same ready sentence used for a streamed answer.

## Consequences

- A follow-up typed after accept is not wiped when the committed lines return.
- A screen-reader listener hears that the restored answer is ready.
- Production is not deployed while the live site returns HTTP 402.
