# ADR 0007: Voice cloning and speech services

- Status: Accepted (owner decision, 2026-12-01). Partly supersedes ADR 0005 (voice only; the avatar stays blocked) and the speech-to-text row of ADR 0006.
- Spec: BUILD.md §8, §12, §14 (B06). Evidence: `docs/research/voice-sdk-gap-map.md`, `reports/Voice twin cloning and idiolect.md`, live probes below.

## Context

The owner asked for a voice-cloning portal and an interactive voice session in which the persona answers in the person's own voice, with speech-to-text at high quality. Live probes on 2026-12-01 (no key values printed):

| Probe | Result |
|---|---|
| ElevenLabs `GET /v1/user/subscription`, keys 1–6 | All `tier: free`, 10,000 credits each, `can_use_instant_voice_cloning: false`, `can_use_professional_voice_cloning: false`, `voice_limit: 3` |
| ElevenLabs `GET /v1/models` | Vietnamese TTS: `eleven_v4`, `eleven_v4_turbo` (0.5×), `eleven_v3`, `eleven_v3_conversational` (0.5×), `eleven_flash_v2_5` (0.5×), `eleven_turbo_v2_5` (0.5×). `eleven_multilingual_v2` has no Vietnamese |
| ElevenLabs `POST /v1/speech-to-text`, `scribe_v2`, fictional Vietnamese fixture | Language `vie` (p = 0.998), word timestamps, one speaker, 1.5 s for a 10 s clip, one diacritic error against the truth file |

ElevenLabs Prohibited Use Policy (elevenlabs.io/use-policy, read 2026-12-01) forbids "creating multiple accounts to abuse free plans", "using our Services for commercial purposes on a free plan", and cloning "any living individual without their explicit and informed consent ... or of any deceased individual in a manner that is reasonably likely to cause harm or infringes applicable post-mortem rights".

## Decision

1. **Synthetic voice is allowed.** `synthetic_voice` and `posthumous_replica_exception` turn on when the voice service ships (B06); `synthetic_avatar` stays off. Flags are enforced server-side in the ABAC decision as before.
2. **Any voice may be cloned, including a deceased person's,** after a short terms confirmation. The user confirms they have the right to use the recordings and that the voice will be labelled as AI. The confirmation is recorded as a `voice_replica` consent event (terms version, account, time) and audited. Revoking it deletes the cloned voice at the provider.
3. **Speech-to-text uses ElevenLabs `scribe_v2`** through a pool of the six ElevenLabs keys, for transcription and live voice input only. No cloning or cloned voices on pooled free accounts. Gemini credit stays reserved for model calls, so Gemini is not an STT fallback. When the pool is exhausted, archive transcription waits for the monthly reset and live voice input reports a paused state; text input keeps working.
4. **Cloning provider.** The ElevenLabs instant-voice-clone adapter is built now and stays off until a capability probe reports `can_use_instant_voice_cloning: true` on the account that will hold the voices. A free cloning provider is selected from the research report and used until ElevenLabs is paid; this ADR is amended with that choice and its evidence.
5. **What a cloned voice may say.** Only the persona's verified answer text (invariant 4 still holds: voice never adds content) and fixed preview sentences. There is no endpoint that speaks arbitrary text in a cloned voice. Every synthetic playback carries a visible "AI voice" label.
6. **Keys never reach the browser.** Batch STT and TTS run in Vercel Functions. Live STT in the browser uses single-use provider tokens minted server-side.
7. **Metering.** A credit ledger records provider, key fingerprint, feature, units and request id per call; no audio, transcript or text. Per-key circuit breakers stop a key at its quota and skip it until its reset time.

## Consequences

- Accepted residual risk R-07: pooling six free accounts breaches the ElevenLabs multiple-accounts clause. ElevenLabs may suspend those accounts; STT then pauses. Cloned voices never live on pooled accounts, so suspension cannot delete a voice.
- Accepted residual risk R-08: cloning a person without their own consent relies on the user's confirmation. Controls: confirmation record, AI label on every playback, voices usable only inside the workspace by members the ABAC allows, deletion on revoke.
- Free-plan output may not be used commercially (ElevenLabs terms). Before a commercial launch, the voice-holding account moves to a paid plan.
- Uploaded samples are licensed to the provider for service improvement under its terms (ADR 0006 R-06 applies to voice data as well).
- AGENTS.md invariant 6 now reads: avatar off (ADR 0005); voice per ADR 0007.
