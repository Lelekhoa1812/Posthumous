# ADR 0244: ElevenLabs preview lines are requested as PCM and levelled like Fish lines

Status: accepted (2026-12-29)

## Context

Preview lines from ElevenLabs were returned as MP3 exactly as the provider made them, although the cache key said `lufs-16`.

## Decision

The synthesiser asks ElevenLabs for `pcm_24000` when a WAV is wanted and adds the WAV header. Previews from both providers go through `renderPlaybackWav` (-16 LUFS, true peak at most -1 dBTP) and are cached as WAV. No codec dependency and no ffmpeg in production.

## Consequences

- Old MP3 cache entries are not reused; the new settings give a new key.
- `pcm_24000` answered on a free-tier key on 2026-12-29 (one two-character test call). 44.1 kHz PCM needs a paid tier and is not used.
