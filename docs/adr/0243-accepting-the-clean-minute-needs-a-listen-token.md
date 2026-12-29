# ADR 0243: Accepting the clean minute needs the token that came with playing it

Status: accepted (2026-12-29)

## Context

`acceptVoiceCut` took only the replica id, so a cut could be accepted without the server having handed it out for listening. Preview-ended reports already needed a signed token.

## Decision

Playing the clean minute returns a signed token bound to the replica, the account, the cut's sha256 and a two-hour expiry. Accept requires it. The token uses a separate MAC prefix from preview tokens. With no signing secret, no token is issued and every accept is refused.

## Consequences

- A token from another account, voice or rebuilt cut, or an expired one, is refused. The listener plays the minute again.
- The token shows the server issued playback, not that the audio was heard to the end; the client still enables Accept only after playback ends.
