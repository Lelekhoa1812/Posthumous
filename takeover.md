# Takeover: build every NIM-free item

_Written 2026-12-29 by the outgoing session. Owner decision: the next agent builds **all** of these. Read `handoff.md` for session state and `AGENTS.md` for invariants._

## Ground rules
- Work on `main`. Commit and push to `origin/main` without asking each time. No AI or co-author trailers. Repo is public: scan staged diffs for secrets.
- Subagents use `grok-4.7-high`. Never fast-mode.
- graphify before reading code; `graphify update .` after code changes. Read `apps/web/node_modules/next/dist/docs/` before app code.
- Failing test first. Update `BUILD_STATE.md` per verified task (next ID T333) and add an ADR for behaviour changes (next 0242).
- Next free migration: `0061`. Never edit an applied migration.
- Do not deploy (live is 402). Do not change frozen gates or talk-room locked items (`handoff.md` section 3).
- `pnpm --filter <pkg> test` and `typecheck` per package (`web`, `@posthumous/services`, `memory`, `answer`, `voice`, `contracts`, `evaluation`). Integration tests use the Neon `test` branch only; do not run them while CI integration runs.

Order: **P0 → A1 → A3 → A2 → A4 → A5 → A6 → A7 → A10 follow-ups → A9 → A8 → A11 → A12.** A12's executor console depends on A11.

## P0. Restricted text comes back after the next snapshot (fix first; was A10)
**Verified by reading code, not yet by a test.** Same code in live `433e387`.
- `restrictClaim` / story RESTRICT set only the claim's `review_state`; the segment stays APPROVED and claim sensitivity is unchanged (`packages/memory/src/review.ts`).
- The immediate tombstone hides the windows. The next `compileRetrievalUnits` rebuilds `SEGMENT_WINDOW` from full `native_text` (`compile.ts:111,130`), including the restricted sentence.
- Window sensitivity stays `NORMAL` for a NORMAL claim, listeners may read NORMAL units (`0018_answer_index_scope.sql:111-135`), and integrity checks only units with `claimIds` (windows have none).

Fix:
1. Failing test in `packages/memory/test/unit/integrity.test.ts`: segment with three sentences, the middle one quoted by a RESTRICTED NORMAL claim; window text must keep the other two and drop the middle one.
2. Carry evidence quote offsets into `CompileClaim` (`snapshot.ts` `loadApproved`), cut restricted slices in `compile.ts`, and include them in the snapshot fingerprint so copy-forward cannot reuse old windows.
3. Check `packages/answer/src/retrieve/segments.ts` `attachSegments`: it reloads segment `native_text` and would restore the sentence. Redact there too, with its own failing test.
4. Extend the leak assertions in `packages/answer/test/integration/retrieve.test.ts` and `packages/memory/test/integration/index-scope.test.ts` (restrict → rebuild → publish → listener cannot see it).
5. Check the other readers of segment text for listeners (citations, "open more of this passage", original audio clip).

Changes retrieval for restricted stories. Tell the owner before shipping; if the fix cannot strip safely, fail closed (hide the whole window).

## A1. Listen token on clean-minute accept (S)
- Now: `acceptVoiceCut` takes `{replicaId}` only (`packages/services/src/voice.ts:2271`); preview-end already requires a signed token.
- Change: new `AcceptVoiceCutRequestSchema {replicaId, token}` (`packages/contracts/src/voice.ts`; do not widen `ReplicaRefRequestSchema`); sign/check a cut token bound to replica, account and cut sha in `voice-token.ts`; `getVoiceCutPlayback` returns it; POST `.../cut/route.ts` reads it; `voice-studio.tsx` `CleanMinute` sends it. Update the integration and route tests that accept without one.
- Accept: missing, foreign, stale-sha or expired token refused; fail closed when the secret is absent. No migration.

## A2. Steadier 10k retrieve p95, gate stays 60 ms (S)
- `sampleCandidate` in `packages/answer/test/integration/retrieve.test.ts` drops 1 of 9 samples, so p95 of 8 is nearly the maximum.
- Change: `analyze` after the 10k insert, at least 3 warmups, at least 30 measured samples.
- Forbidden: raising 60, retry-until-pass, best-of, dropping outliers, changing SQL to shrink the number. Confirm on CI's Neon job.

## A3. Test the rebuilt-cut hash mismatch (S)
- ADR 0011: on a sha mismatch activation **does not refuse**; it skips the model probe and keeps the default. Test that behaviour, do not change it.
- Export a small helper used by `loadActivationReference` (`voice.ts` about line 1555) and test it in `packages/services/test/unit/voice-fish-model.test.ts`; assert the probe is not called.

## A4. Fix stale notes (S, docs only)
- `BUILD_STATE.md`: header region `cle1` → `sin1` (`apps/web/vercel.ts`, ADR 0014) and "Last updated"; B06d PENDING → IN_PROGRESS (UI exists; live Fish and real mic unverified); B08 and B06d.2 "apply to production pending" notes are closed by later rows; keep X2 residuals (browser check, native Vietnamese).
- `docs/quality/conversation-gap-inventory.md` C-G53: pair60 cand answered pnd-12, but do not mark closed (no valid live pair).
- `docs/quality/definition-of-done.md` status block dated 2026-12-01; `docs/ops/release-readiness.md` (region, 402, migrations to `0060`, old `0042` line).
- Do not claim a production schema head or any VERIFIED state you did not observe.

## A5. Level ElevenLabs preview audio (M)
- `previewVoice` levels only Fish WAV; ElevenLabs returns MP3 (`packages/voice/src/providers/elevenlabs.ts` `elevenTts`), unlevelled, under a cache key that says `lufs-16`.
- Prefer requesting PCM from ElevenLabs (check current docs) and reusing `renderPlaybackWav`; fallback is the existing ffmpeg helper in `audio/probe-wav.ts`. No new codec dependency.
- Accept: −16 LUFS, true peak ≤ −1 dBTP, AI provenance kept, old cache entries missed. Test with a named synthesiser double.

## A6. Classify pair60 misses (M, analysis only)
- Input `.goal-loop/v24/pair60/cand/{trace.jsonl,report.md}`; output `miss-classification.md` beside it (git-excluded), short summary in `docs/quality/` if useful.
- First pass by an auditor: 28 coverage misses = 14 judge exhausted/deadline, 8 planner abstain with gold in pack, 3 partial, 2 relevance `unrelated` (kin-05, ut-13), 1 outcome mismatch (ct-01). Unsupported: xl-10, pnd-28, pb-20. Recheck; do not re-run eval.

## A7. Text-mode grounding regression suite (M)
- C-G36 is a whole product-layer item; only its unbuilt adopt-now part is in scope (also D1 in `gap-breakdown-2026-12-11.md`): an offline `MEMORIAL_TEXT` suite scoring grounding and refusal, logging pass/fail and reason codes only.
- Reuse `packages/evaluation/src/eval/metrics.ts`. Cases: grounded answer passes, unsupported span fails, refusal passes, logs carry no text. Gemini must not write or check answers.

## A8. Resumable upload into quarantine (L, B02)
- Exists: upload schemas (`packages/contracts/src/api.ts` about 327), tables `blobs/assets/uploads` (`0003`), multipart helpers (`packages/storage/src/multipart.ts`), `ingestAsset` workflow ending `QUARANTINED/no_scanner`. Missing: service, routes, UI.
- Slices: service + tests → routes under `/api/v1/memorials/[subjectId]/uploads` and `/api/v1/uploads/[id]/{parts,complete,abort}` → complete starts `ingestAsset` → resume UI (list server parts) → asset status page. Handle the 5 MiB minimum part size; server computes SHA-256.
- Never call `promoteQuarantineToOriginal`; no scanner, parsers or ASR; viewers never read quarantined bytes. Browser CORS to Neon storage is unverified.

## A9. Write the event graph (M, B04; BUILD.md about lines 369-381)
- `events`/`event_claims` tables exist (`0004`); nothing writes them.
- Extend the extraction schema and `persistExtraction` to write PENDING events linked to claims; review approves/restricts them with the story and bumps `policy_epoch`; unknown dates stay unknown. `0061` to allow `EVENT` in `review_items.target_type`.
- Tests use a named router double (no NIM needed). Live extraction uses the `slm` chain, NIM first.
- Leave retrieval ignoring `EVENT` units; including them changes answers and needs the eval.

## A11. Incident workflow and admin ops UI (L, B08)
- Exists: `authority_cases`, `misuse_reports`, `workflow_jobs`, `openCase`/`recordDecision`, `transitionSubject` (freeze), ABAC with MFA for operator freeze. No routes or UI.
- Slices: report API → dispute/freeze API (bump epoch, stop generation) → job metadata API → admin UI. Metadata only; check RLS read policies first; never bypass MFA.

## A12. Persona studio and executor console (L, U1; BUILD.md §9 Screens)
- Persona page: style evidence, coverage, publish eligibility and failures over `packages/memory/src/idiolect/persona.ts`; no free-text safety override.
- Executor page: case status, grants, disputes/freeze (from A11), export/erasure; no automatic activation or consent expansion. EN/VI, widths 1440/1024/768/390. Visual check needs a running server.

## Done means
Each item has a failing-then-passing test (or a doc diff), package tests and typecheck green, `BUILD_STATE.md` updated, pushed, CI green. Report anything you could not verify.
