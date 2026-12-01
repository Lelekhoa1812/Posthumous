# ADR 0005: Synthetic voice and avatar stay BLOCKED

- Status: Accepted (2026-12-01). Voice superseded by ADR 0007; the avatar remains blocked.
- Spec: BUILD.md §8, §12, §14

## Decision

- Flags `synthetic_voice` and `synthetic_avatar` default to off and are enforced server-side in the ABAC decision (`feature_blocked`), not only in the UI.
- No provider contract, posthumous-use authorisation or voice/face enrolment exists. No local cloning model is used as a workaround.
- Voice mode uses original recorded audio (source playback) and device speech synthesis for generic narration, with a persistent "not the subject" label.
- Visual mode uses original video playback only.

## Exit criteria

A signed provider contract that permits this use, subject enrolment consent recorded in `consent_events`, the B06/B07 parity, latency and revocation tests, and a new ADR.
