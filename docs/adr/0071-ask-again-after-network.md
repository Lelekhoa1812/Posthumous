# ADR 0071: Ask again after a network drop uses a new request id

Status: accepted (2026-12-28)

## Context

A dropped talk-room stream cancelled the turn on the server. Try again reused the same request id, which then became an unknown outcome. The network copy also said the drop happened before the answer came, even when lines were already on screen.

## Decision

After a network drop, the room offers Ask again with a new request id, the same recovery used after Stop. Try again is not offered for `network`. Stop and barge-in clear the unsent request id. The network copy says the connection dropped, without claiming the answer had not started. Copy and Quote stay available when verified lines already arrived. Citation and safety gates are unchanged.

## Consequences

- A listener can ask the same words again without replaying a cancelled request id.
- Production is not deployed while the live site returns HTTP 402.
