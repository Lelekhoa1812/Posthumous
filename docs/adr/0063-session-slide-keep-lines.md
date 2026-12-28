# ADR 0063: A talk session stays alive while the listener asks, and earlier lines stay on screen

Status: accepted (2026-12-28)

## Context

A talk session expired 30 minutes after it opened, even if the listener was still asking. Start again then opened a new session and replaced the visible conversation with an empty restore.

## Decision

Each newly accepted turn slides `expires_at` forward by 30 minutes. Start again keeps the lines already on screen, marked as the earlier conversation, behind a New conversation divider. Those earlier lines stay read-only for playback and feedback. Restore of a reused session still passes the existing snapshot, epoch, and grant checks.

## Consequences

- A long visit is not cut off at 30 minutes from open.
- Starting again does not wipe the conversation from the screen.
- This is session and talk-room work. Production is not deployed while the live site returns HTTP 402.
