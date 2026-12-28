# ADR 0069: The idle talk room says when the browser is offline

Status: accepted (2026-12-28)

## Context

The talk room already tracked `navigator.onLine` so it could say the connection had returned after a network failure. While the listener was idle and had not yet asked, the room stayed silent about being offline.

## Decision

When the room is ready, there is no current issue, and the browser is offline, the status line says the listener appears to be offline and should check the connection before asking. A failure already on screen is left in place. The existing online/offline listeners stay; Next.js `useOffline` is not used, because that hook needs an experimental flag and otherwise always returns false.

## Consequences

- A listener who is offline before asking is told, instead of discovering it only after a failed send.
- Production is not deployed while the live site returns HTTP 402.
