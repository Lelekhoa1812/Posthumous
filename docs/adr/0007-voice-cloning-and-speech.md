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

## Amendment 1 (2026-12-01): Fish Audio, fallback STT, playback, owner provisioning

Live probes on 2026-12-01 (fingerprints only, no key values printed):

| Probe | Result |
|---|---|
| Fish `POST /model` (multipart, `train_mode=fast`, `visibility=private`) on $0 keys | 201, state `trained` at once, languages detected; free |
| Fish `POST /v1/tts`, header `model: s2.1-pro-free` | 200 on $0 keys; `s2.1-pro` and `s1` return 402 |
| Fish `DELETE /model/{id}` | 204, then `GET` returns 404 |
| Fish `POST /v1/asr` | 402 on $0 keys; on the $1 key with `language=vi` it returned Cantonese text |
| Fish one-shot JSON `references` | 400; persistent private models are used instead |

Owner decisions (AskQuestion): `fish_terms: use_silent`, `fish_stt: en_fallback`, `listener_playback: voice-first`, `posthumous_path: immediate`.

1. **Fish Audio is the free cloning provider.** A clone is a private Fish model on one pooled key, pinned to that key by its fingerprint (`fish_audio:<fp12>:<modelId>`). ElevenLabs instant cloning is used automatically when a key's subscription probe reports `can_use_instant_voice_cloning`. Our own copy of every accepted sample is the system of record, so a voice can be rebuilt on another provider.
2. **The terms modal does not mention Fish training** (owner decision). Fish's terms may allow service improvement on uploaded audio. This is residual risk R-11.
3. **STT fallback.** ElevenLabs Scribe handles all STT. Fish ASR is used only for English when every Scribe key is unavailable, and the server rejects any Fish result in the wrong script.
4. **Strict clone quality gate.** Samples are validated on the server (16-bit PCM WAV, at least 16 kHz, level, clipping, SNR, speech share), and a rejected sample is never stored. At least 30 s of accepted speech is required (90 s recommended). After cloning, three fixed probes per language are spoken in the new voice and transcribed with Scribe. The voice is approved only when every probe is in the right script, all but one probe pass, and the mean token error rate is at most 0.10. A failed voice is deleted at the provider and the replica records why. The cloner must then listen to the previews and activate the voice.
5. **Voice-first playback for listeners.** Memorial answers auto-play in the cloned voice, with captions and the "AI voice" label always shown.
6. **The owner provisions the voice for a deceased person** under ADR 0008. `synthetic_voice` and `posthumous_replica_exception` are now on.

## Provenance metadata (2026-12-03)

Owner decision (2026-12-03): every synthesised (cloned-voice) audio response carries machine-readable provenance that it is AI-generated. **Metadata only; there is no in-audio watermark.** This adds to rule 5 (the visible "AI voice" label) and does not replace it.

Emitted by `tagSynthesisedAudio` in `packages/voice/src/provenance.ts`, applied in `packages/services` (`previewVoice`, `speakMemorialSpoken`) so that every route serving synthetic audio gets the same values:

| Surface | Value |
|---|---|
| Response headers | `x-ai-generated: true`, `x-ai-disclosure: AI_REPRESENTATION`, `x-ai-generator: posthumous-tts/<provider>/<model>`, `x-ai-generated-at: <ISO time>` |
| Response header | `content-credentials: {"digitalSourceType":"http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia","generator":"posthumous-tts/<provider>/<model>","disclosure":"AI_REPRESENTATION"}` (IPTC-style) |
| WAV container | `LIST/INFO` chunk after `fmt ` with `ICMT` (disclosure comment) and `ISFT` (generator tag). The RIFF size is rewritten; the `data` chunk is untouched |
| MP3 container | ID3v2.4 tag at the start with `TXXX:AI_GENERATED` = `AI_REPRESENTATION` and `TSSE` = generator tag. A leading ID3 tag already present is replaced |

Routes covered: talk line audio (`/api/v1/talk/.../lines/[lineIndex]/audio`, WAV) and voice preview (`/api/v1/voice/replicas/[replicaId]/preview`, WAV from Fish or MP3 from ElevenLabs). The preview's former `x-ai-generated: voice` header is now `true`; nothing in the repository read the old value.

Rules:

1. **Only synthesis is labelled.** The keeper's original recordings are not: `speaker-clip` (the keeper's own take) and the cut playback (`getVoiceCutPlayback`, which returns a short-lived URL to the original recording) carry no provenance headers. Route tests assert this.
2. **No identifiers.** The values hold only the provider and model name. No subject name, spoken text, prompt, replica id, account id or key fingerprint (AGENTS.md invariant 7).
3. **Not exposed to browsers.** The app sets no CORS headers on these routes, so `access-control-expose-headers` is not added. Add it only if CORS is added.
4. **Fail closed.** `tagSynthesisedAudio` throws for any container it cannot tag, so synthetic audio cannot leave unlabelled.
5. **Not a watermark.** The metadata is removed by re-encoding or by stripping tags, and is not evidence on its own. The visible label and the consent record remain the primary controls.
