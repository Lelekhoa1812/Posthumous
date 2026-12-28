# Mission v6: enterprise scale, grounding precision and trust

Started 2026-12-07. Continues `mission-v5.md` (kept for history; its c63–c78 records stay there, c79 is recorded when all four runs finish). This file is the single open-items ledger for the autonomous Investigate → Design → Implement → Execute → Test → Evaluate → Audit → Repair → Refine → Revalidate loop. `BUILD_STATE.md` records verified tasks. Research behind this list: `reports/Posthumous benchmark gap analysis.md` and `research_notes/Posthumous benchmark gap analysis/` (public sources; each note marks verified, snippet-only and unverified claims).

## Owner decisions (2026-12-07)

| Decision | Choice |
| --- | --- |
| Workstreams | Grounded QA precision; voice naturalness at scale; security, RLS and erasure; scale, SLOs and production blockers |
| Benchmarks | Voice assistants; memorial and legacy AI; grounded-QA and RAG stacks; enterprise trust UX (public sources only) |
| Autonomy | Auto-commit and push verified waves to `origin/main`. Apply later forward-only migrations to Neon `production` once they pass on `test` and CI is green. Gold edits, paid or credit-consuming runs, and production credentials in eval sandboxes still need an explicit owner decision |
| Sequencing | Verify Wave 17 offline now. Apply `0046` to Neon `test` only after `c79` finishes (it reads `test`) |
| Commits | No `Co-authored-by` or AI trailers, ever |

## Recorded decisions the research must not override

- Death activation needs a verified death record and executor authority, with no inactivity timer (`research/BUILD.md`). A dead-man switch is therefore out unless the owner revises the spec.
- ADR 0007 records metadata-only synthetic-speech marking (2026-12-03). Re-open the watermark only with provenance-survival data (item P9).
- Synthetic avatar stays off (ADR 0005).

## Wave 17 close-out (in flight)

| Id | Item | Status |
| --- | --- | --- |
| W17-1 | Offline gates: typecheck, unit, lint, build, axe 39/39, talk-e2e 13/13, app-e2e 8/8 | done 2026-12-07 (one test race fixed in `app-e2e.mjs`) |
| W17-2 | Independent reviews of 17A (security) and 17B (voice) diffs | done; findings in the review table below |
| W17-3 | `c79` f/a/b/c recorded in `mission-v5.md`, non-gold lines in `non-gold-citations-audit.md` | done 2026-12-07 |
| W17-4 | `0046` and `0047` on `test`, then live integration suites (db 54, answer 16, services 79) | done 2026-12-07 |
| W17-5 | Commit, push, CI green, `0046`/`0047` on production, smoke 8/8 | done 2026-12-07 (`dbbd014`, CI `47733921350`) |

## Review findings on Wave 17 (2026-12-07)

| Id | Finding | Status |
| --- | --- | --- |
| R1 | `0046` blobs policy would hide the original-clip blob from VIEWER (the only viewer path that reads `blobs`) | fixed in the unapplied `0046`: VIEWER sees only the AVAILABLE original of an APPROVED, audience-visible asset; RLS test updated, live proof pending |
| R2 | Talk room: mic left live if unmounted during the permission prompt; blob URL leak after unmount; no `nosniff` on original route; Smart Turn fetch had no timeout | fixed, unit tests pass |
| R3 | Erasure storage-stage counts: failed stage recorded 0, a retry overwrote the running total, and retries recounted objects already removed | fixed in Wave 18, shipped `0b7697b` (`0048`). Counts are per object that existed: `deleteObjectWithReceipt` returns `existed`, a missing key is a 404, and any other head error fails closed. Unit 3 new, live heartbeat test added; `0048` on `test` and production; CI green; smoke 8/8 |
| R4 | Stale `RUNNING` erasure reclaim (20 min) had no heartbeat, so a live slow stage could be reclaimed and run twice | fixed in Wave 18 (`0b7697b`): worker touches the request every 60 s of storage progress (`app.touch_erasure_request`, `0048`, worker-only, own workspace, RUNNING only). Residual: a single S3 call blocked for more than 20 min is still reclaimable; no lease token yet |
| R5 | `accept_invitation` returns the invitation role even when an existing membership has a higher one (response and audit only) | fixed `37cf197`: accept returns the most privileged active membership, with a live regression test (EXECUTOR accepting a VIEWER invite gets EXECUTOR). The `memberships` unique index is per role, so accept adds a row rather than skipping |
| R6 | `invite-accept.tsx` shows generic copy for `invitation_email_mismatch`; `completeInviteAccept` returns only a boolean | done 2026-12-29 (T192): `completeInviteAcceptDetailed` returns the code, and the page shows `acceptEmailMismatch` |
| R7 | `blobs` SELECT for CONTRIBUTOR has no uploader or state filter | fixed `6444698` (`0049`): `blobs.uploader_account_id` backfilled from the asset or upload; CONTRIBUTOR reads only own blobs; `policy_epoch` bumped. Applied to test and production; db integration 58/58 with 4 new RLS tests; CI green on `fb248c9`. Live memory pipeline test (`MEMORY_LIVE=1`) not run: it calls the router and embedder, which needs owner approval |

## Backlog from the benchmark report (ranked by impact, then effort)

| Id | Item | Done check |
| --- | --- | --- |
| P1 | Passkey or security-key option on step-up (no WebAuthn code existed; step-up was an emailed code with a 10-minute grant) | **Built 2026-12-07 (option B, ADR 0012, `Accepted`).** `0050`–`0053`: credentials and one-use challenges with RLS; definer functions for add, revoke, counter and step-up grant; `policy_epoch` bumped across the account's workspaces. Passkey assertion writes the same grant as the email code. Enrolment and removal need a fresh step-up. Tests: 11 live passkey tests and 4 config unit tests; services 92/92 live; db 58/58. Still open: `WEBAUTHN_RP_ID` and `WEBAUTHN_ORIGINS` set on Vercel production 2026-12-07 and redeployed; a signed-in enrolment on production is not yet verified; a real authenticator ceremony (no virtual authenticator in CI); axe on `/app/security`; CI on the commit |
| P2 | Three-level citation labels (supported, partial, not) with evidence sets; strict and lenient precision | Precision reported both ways; judge–human kappa on a stratified sample |
| P3 | Judges run in both orders; disagreement rate as a health metric | Reported every run; threshold set on a held-out split |
| P4 | Interval gates: resample by question; minimum claim counts for failure gates (Wilson and zero-failure bounds already exist in `packages/evaluation/src/eval/metrics.ts`) | 95% lower bound on coverage; upper bound on unsupported; about 300 claims for < 1% |
| P5 | Risk-coverage sweep on margin, reranker and judge verdict versus raw LLM confidence | AURC per signal; coverage at selective risk ≤ 0.01 |
| P6 | Full-Duplex-Bench-style turn metrics on a consented, labelled EN+VI set (about 700 items, frozen before tuning) | Pause takeover near 0, interruption takeover near 1, smooth latency, false end-of-turn by language. Needs owner input for consent and labelling |
| P7 | Smart Turn threshold and VAD sweep on production hardware | Per-decision p95 on the production instance; Vietnamese particle false cut-off rate |
| P8 | Shutdown export drill, deletion certificate, heir-visible expiry date | Drill: export, delete, certificate; expiry visible in heir UI |
| P9 | Provenance survival round trip through the real transcode and stream path | Tags present after transcode; result goes to the owner's watermark decision |
| P10 | Vietnamese FTS configurations and embedder bake-off | Recall at 30 by language; cross-lingual query check |
| P11 | CI gates: axe in both themes, WCAG 2.2 target size 2.5.8, focus not obscured, nonce CSP on subject routes, `microphone=(self)` on talk routes | **Partly done 2026-12-07 (Wave 18):** found that the "axe" audit had never run axe-core (undeclared dependency, silent fallback to built-in heuristics). `axe-core@4.14.1` is now a dev dependency, the `wcag22aa` tag is on, CI fails if axe cannot load, and axe runs before keyboard traversal. 39/39 real axe passes. Dark-mode computed contrast already runs in the axe audit. `microphone=(self)` is set in `next.config.ts`. Nonce CSP is incompatible with `cacheComponents` / Partial Prerendering, so the app keeps the guide's non-nonce policy (T193 locks that). Still open: a dedicated focus-not-obscured check |
| P12 | Wellbeing controls: session nudges, cool-off, human-support exit, dependence metric | Metric stores no subject content (invariant 7) |
| P13 | Reranker over top 50; HNSW `ef_search` sweep against exact search | Recall at 30 versus exact; p95 by snapshot tier |

## Carried external blockers (`docs/ops/release-readiness.md` §5)

No malware scanner or media worker; no real TOTP or WebAuthn MFA in Neon Auth; no identity or death-verification service; dev-only shared SMTP; credential rotation and preview store isolation; paid no-retention model and speech contracts; legal sign-off X6. Time-sensitive: confirm the OAIC children's privacy code registration (due 2026-12-10, unconfirmed) before the privacy page claims anything about it.

## Conversation track (2026-12-07)

Full inventory, sources and evidence grades: `docs/quality/conversation-gap-inventory.md`. Ranked gaps: C-G1 end-of-turn is slower than a human gap (fallback 1.5 s; verdict target p50 800 ms); C-G2 no listener acknowledgements from the memorial's voice; C-G3 the verdict pass uses a simulated oracle, not real Smart Turn on real frames; C-G4 no first-audio budget; C-G5 echo and barge-in unverified on hardware; C-G6 Vietnamese turn cues are unlabelled; C-G7 no repair scenarios; C-G8 full-duplex not built (cascade kept on purpose, grounding needs the transcript first).

Next, local and free: C-G3 and C-G5 (real-frame replay, echo tail injection), then C-G7 repair scenarios and the C-G4 budget for owner sign-off. Tuning and acknowledgements wait for the owner decisions in that file, section 5.

## Turn-taking track: outcomes (2026-12-07)

- Research: four public-source notes and one report, `reports/Conversational agent turn-taking benchmarks.md` (title "Measure turn-taking gaps before tuning Talk"). Notes in `research_notes/Conversational agent turn-taking benchmarks/`. The v2 talk-room bug list is partly stale; `code_audit_of_v2_bugs.md` records which items the code already fixes (cue self-interruption, Smart Turn v3.2 and worker, backchannel recognition, PCM ducking).
- Shipped: repair requests replay the last spoken answer from the clip cache, with no new question and no model call (`51bd795`). Unit 317/317. Not device-tested.
- CI fix: the router failover test used a 100 ms wall-clock bound that flaked on CI (112 and 124 ms). Loosened to 1 s, which still excludes the 30 s cooldown (`c4e58c1`). Two bounds of 150 and 200 ms remain in that file; they carry the same risk.
- Corrected: the live end-of-turn path is `CANDIDATE_MS` (400 ms) plus local model time when the verdict is complete. The 1.5 s fallback applies only without a verdict (3.0 s, or 4.2 s on hesitant tails, after an incomplete one).
- Still open: C-G3 (real-frame replay through Smart Turn), C-G5 (echo on hardware), C-G2 (acknowledgements; paid TTS, owner decision), C-G6 (Vietnamese labels, owner consent), C-G4 (first-audio budget, owner sign-off). Consent and paid-run items need an owner decision before they start.

## Open owner questions

1. P6 needs consented speakers and labelling effort for the EN+VI turn set.
2. Should a text-only (`MEMORIAL_TEXT`) grantee be able to hear the subject's original archive clip on an `ORIGINAL_PLAYBACK` turn? Today access follows RLS on approved, audience-visible assets plus the Talk gate, with no `memorial_voice` ABAC (BUILD.md F06 and ADR 0010 treat original recordings as a separate tier from synthetic voice). A reviewer flagged it as a gap; I left behaviour unchanged pending your call.
3. EU AI Act Article 50 application date conflicts across sources; counsel decides scope for audio labelling.
