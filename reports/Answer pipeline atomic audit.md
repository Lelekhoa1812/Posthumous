# Atomic Audit: Posthumous Answer, Retrieval, Grounding, Relevance, Router & Evaluation Pipeline

**Date:** 5 December 2026  
**Scope:** `packages/answer`, `packages/router`, `packages/runtime`, `packages/services`, `packages/memory`, `packages/evaluation`, `apps/web/src/app/api/v1/talk/[sessionId]/turns/route.ts`  
**Evidence inspected:** Source files on `HEAD`, plus live US-region traces and logs `c72`, `c73`, `c74a`, `c74b`, `c74c` (`borman`) and `fictional` fixtures.

---

## Executive Summary

Six structural engineering defects — not model capacity limits — account for almost every remaining gate failure and more than half of non-LLM server latency:

1. **Router ignores `opts.deadlineMs` & `AbortSignal` during key cooldowns (`packages/router/src/client.ts`, `state/memory.ts`, `state/redis.ts`):** When Gemini keys hit 429 (`30 s` cooldown), `acquireKey` loops against a `240 s` attempt budget instead of the caller's `5 s` deadline, holding finished NIM hedge plans hostage for **~3.1–4.2 s per turn** and starving the OpenRouter third leg.
2. **Excessive sequential DB/ledger round trips (`packages/answer/src/turn.ts`, `packages/services/src/talk.ts`, `packages/runtime/src/ledger.ts`):** Pure deterministic functions (`classify`, `extractQuery`, already-resolved `profilePromise`, template-only `style`) each execute **two Postgres `FOR UPDATE` transactions** via `runStep` (~150 ms each), while `runTalkTurn` adds 6–8 redundant pre/post DB round trips. Eliminating ledger ceremony on pure/read-only steps and parallelising safe setup cuts pre-plan wall time inside `runTurn` from **1,040 ms p50 / 1,539 ms p95** down to **~420 ms p50 / ~620 ms p95** (and cuts full API route overhead by **~1.4–1.8 s**).
3. **Borrowed contextless epistemic disclaimers (`"I don't know."`, `"I don't remember that."`):** Accounts for **100 % of abstention failures** in `c73` (`borman-unknown-children-said`) and `c74a/b/c` (`borman-unknown-street`, `borman-unknown-sleep`). `checkRelevance` inspects quotes stripped of their unit/interviewer context, so it approves `"I don't know."` lifted from an unrelated topic.
4. **Multi-hop over-dropping under `failClosed` (`packages/answer/src/relevance.ts:157`):** Dropping every individually `partial` proposition destroys valid 2-part multi-hop answers (`borman-multi-christmas`, `borman-multi-child-home`) whenever NIM answers, because each half of a two-part question is legitimately `partial` on its own while the pair is complete.
5. **Speaker-split & missing contextual chunk headers (`G2`) + unstemmed English FTS (`simple` dictionary):** `planBorman` (`corpus-plan.ts:137`) detaches every Harwood question from Borman's answer (`borman-catch-up` loses "Vanguard", `borman-explorer` loses "Explorer 1", `borman-orbit` loses "Moon orbit"), and fictional `retire-en` fails lexical FTS because `simple` does not stem `"retire"` → `"retired"` and the guided-capture prompt is excluded from indexed text.
6. **Spoken-length `ST-7` & `verbatimLong` (`S2`) + PDF header contamination:** Embedded PDF page headers (`Johnson Space Center Oral History Project Frank Borman 13 April 1999 12-30`) sit mid-sentence in `borman-multi-wife` (inflating 34 words → 45 words and muting speech via `exceedsSpokenCap`). Meanwhile, `addedByStyle` strips all verbatim lines leaving `ST-7` `not_measured` (a hard-gate failure) on Borman while long oral-history sentences (`40–58` words) stay unsplit in TTS.

---

## 1. Server Turn Latency Audit (`turn.ts`, `talk.ts`, `ledger.ts`, `client.ts`)

### 1.1 Exact Sequential Await Chain (Current State)

Measured US-region stage timings from `c73-trace.jsonl` (n = 97–107 turns, `iad1` → Neon `us-east-2`):

| Stage | n | p50 (ms) | p95 (ms) | Mean (ms) | What actually executes |
|---|---:|---:|---:|---:|---|
| `safety` | 107 | 151 | 180 | 157 | 0.05 ms regex `classify()` wrapped in 2× Postgres `runStep` txns |
| `query` | 97 | 185 | 259 | 187 | 0.1 ms regex `extractQuery()` wrapped in 2× `runStep` txns (**lock-contended** with `embed` on `turns` row `FOR UPDATE`) |
| `embed` | 97 | 323 | 809 | 367 | NIM embed HTTP (~170 ms) + 2× `runStep` txns (~150 ms) |
| `retrieve` | 97 | 400 | 446 | 397 | 3 SQL queries (~250 ms) + 2× `runStep` txns (~150 ms) |
| `authorize` (`style_profile`) | 97 | 151 | 176 | 155 | Awaits already-resolved `profilePromise` wrapped in 2× `runStep` txns! |
| `plan` | 97 | 4,245 | 7,587 | 3,639 | Gemini/NIM LLM + 2× `runStep` txns (+ repair when needed) |
| `entail` | 4 | 1,068 | 1,073 | 906 | LLM entailment (only non-exact paraphrases) + 2× `runStep` txns |
| `verify` (`relevance`) | 95 | 729 | 1,478 | 677 | LLM relevance check (no `runStep`; runs parallel to `style`) |
| `style` | 95 | 154 | 179 | 158 | 0.05 ms template on 1-line answers wrapped in 2× `runStep` txns! |

**Observed `runTurn` pre-plan wall time** (`safety + max(query, embed) + retrieve + authorize`): **p50 = 1,040 ms, p95 = 1,539 ms** — **excluding** `acceptTurn`, `claimTurn`, `session`, and `snapshot` (which are unmeasured in `timings` and add another **~400–550 ms**).

#### Full Production Request Waterfall (`POST /api/v1/talk/[sessionId]/turns`)

```text
[PRE-PLAN — 18–19 sequential DB transactions before planAnswer starts!]
1.  apiActor(request)                                               [~10–40 ms]
2.  admitTalkTurn():                                                [apps/web/.../turns/route.ts:31]
      2a. loadSession(actor, sessionId)         -> DB txn #1        [~75 ms]  (REDUNDANT!)
      2b. dbTurnWindow.countSince()             -> DB txn #2        [~75 ms]
3.  runTalkTurn():                                                  [packages/services/src/talk.ts:708]
      3a. loadSession(actor, sessionId)         -> DB txn #3        [~75 ms]  (REDUNDANT!)
      3b. getTalkGate(actor, subjectId)         -> DB txn #4 (4 SQL)[~150 ms]
      3c. viewerContext(actor, subjectId)       -> DB txn #5 (2 SQL)[~100 ms]
      3d. subjects.select("locale")             -> DB txn #6        [~75 ms]  (REDUNDANT — getTalkGate already read subjects!)
      3e. heardForPreviousTurn() (if barge-in)  -> DB txn #7        [~75 ms]
4.  runTurn():                                                      [packages/answer/src/turn.ts:242]
      4a. acceptTurn()                          -> DB txn #8 (5 SQL)[~150 ms]
      4b. claimTurn()                           -> Redis + DB #9    [~90 ms]
      4c. sessions.selectAll()                  -> DB txn #10       [~75 ms]  (REDUNDANT — acceptTurn already loaded session!)
      4d. snapshots.select(...)                 -> DB txn #11       [~75 ms]  (parallel with historyPromise DB txn #12)
      4e. timed("safety", 0) -> runStep()       -> DB txns #13, #14 [~151 ms] (PURE REGEX!)
      4f. Promise.all([
            timed("query", 1) -> runStep()      -> DB txns #15, #16 [~185 ms] (PURE REGEX, lock-contended with embed!)
            timed("embed", 2) -> runStep()      -> DB txns #17, #18 [~323 ms] (HTTP + 2 DB txns)
          ])
      4g. timed("retrieve", 3) -> runStep()     -> DB txns #19, #20 [~400 ms] (retrieve DB #21 + 2 runStep txns; parallel w/ profilePromise #22)
      4h. timed("authorize", 4) -> runStep()    -> DB txns #23, #24 [~151 ms] (WRAPS ALREADY-RESOLVED profilePromise!)
5.  timed("plan", 5) -> runStep PRE             -> DB txn #25       [~75 ms]  <-- PLAN LLM FINALLY STARTS HERE!

TOTAL PRE-PLAN LATENCY:
  - Inside runTurn() alone (eval):        ~1,450–1,600 ms p50 (~2,050 ms p95)
  - Full production API route:            ~1,950–2,200 ms p50 (~2,700 ms p95)

[POST-PLAN — before first SSE line/answer reaches browser]
6.  plan runStep POST                           -> DB txn #26       [~75 ms]
7.  verifyPlan() (sync, <1 ms) [+ repairPlan if needed]
8.  entailStep() (only if paraphrase; skipped on exact quotes)
9.  groundFacts() (sync, <1 ms)
10. Promise.all([
      checkRelevance() (no runStep)             -> LLM              [~729 ms p50]
      timed("style", 9) -> runStep()            -> DB txns #27, #28 [~154 ms] (0.05 ms template for 1-line answers!)
    ])
11. presentLines() + answerEnvelope() (sync, <1 ms)
12. commitTurn()                                -> DB txn #29 (6SQL)[~150 ms]
13. loadEvidence()                              -> DB txn #30 (3SQL/ref)[~150–250 ms] (REDUNDANT — seenPack already has unit/segment/asset!)
14. visibleUnits()                              -> DB txn #31       [~75 ms]  (REDUNDANT — RLS already filtered pack!)
15. storeSpeech()                               -> DB txn #32       [~75 ms]  (SEPARATE UPDATE instead of inside commitTurn!)
16. send(encodeSse("answer", view))                                 <-- FIRST VERIFIED LINE REACHES CLIENT HERE!

TOTAL POST-PLAN OVERHEAD (excl. relevance LLM): ~550–700 ms of pure DB round trips!
```

### 1.2 Root Cause of `c74` 5.2 s Plan Latency (`packages/router/src/client.ts`)

In `packages/router/src/client.ts:111-116`, `opts.deadlineMs` (passed as `5_000` by `plan.ts:69`) is **completely ignored**:
- `client.ts:111`: `const budgetS = opts.budgetS ?? BUDGET_S;` (`420 s`)
- `client.ts:115`: `const rateLimitMs = opts.rateWaitLimitMs ?? RATE_WAIT_LIMIT_S * 1000;` (`1,800 s`)
- `client.ts:151`: `attemptDeadline = Math.min(deadlineMs, nowMs + ATTEMPT_BUDGET_S * 1000)` (`240 s`)
- `state/memory.ts:83-89` and `state/redis.ts:71-79`: Neither checks `opts.signal?.aborted`. When all working Gemini keys are cooled for `30 s` (`COOL_429_S`), `soonest <= attemptDeadline (240 s)` is true, so `acquire()` loops `setTimeout(10..50)` for the **entire 5,000 ms**, preventing leg 0 (Gemini) from failing over to leg 1 (NIM)!
- Meanwhile, leg 1 (NIM lightning) starts at `hedgeMs = 1,000 ms` and finishes at `~1,900 ms`, then sits in `held` (`roles.ts:163`) doing nothing for **3,100 ms** until `withDeadline` fires at `5,000 ms` + `150 ms` grace!
- Worse, if NIM also fails or is slow, `opts.signal.aborted` is already true at `5,000 ms`, so the OpenRouter third leg (`roles.ts:209`) **never executes**.

### 1.3 Safe Parallelisation & DB Consolidation Plan (Invariant-Preserving)

Every optimisation below preserves all 8 invariants from `AGENTS.md` (1: `withActor` RLS everywhere; 3: `policy_epoch` checked at accept, retrieve, and commit; 4–7: zero likeness or content emitted before auth, safety, and verification):

| # | Optimisation | Files | Invariant safety proof | Expected ms saved (p50 / p95) |
|---|---|---|---|---|
| **L1** | **Honour `opts.deadlineMs` & `opts.signal` in router** (`budgetMs = min(deadlineMs, budgetS*1000)`, `rateWaitLimitMs = 0` when `deadlineMs` set, abort-aware `acquireKey`/`sleep`) | `packages/router/src/client.ts`, `state/memory.ts`, `state/redis.ts`, `state/types.ts` | Pure timeout/failover correctness; no auth/RLS impact. Allows immediate failover when Gemini keys are cooled (`< 2 ms` instead of `5,000 ms`). | **3,100–4,250 ms** during 429s; unlocks OpenRouter leg 3 |
| **L2** | **Remove `runStep` ledger wrapping from pure deterministic & read-only steps (`safety`, `query`, `style_profile`, template-only `style`, read-only `retrieve`)** | `packages/answer/src/turn.ts` | `turn.ts:2` states *"The ledger runs each model step at most once."* `classify`, `extractQuery`, `loadApprovedStyle`, and `retrieve` are deterministic/idempotent reads with zero external side effects or billing. `relevance` already skips `runStep` (`turn.ts:615`). Keep `runStep` strictly on non-idempotent LLM calls (`plan`, `repair`, `entail`, and `style` only when `later.length > 0`). | **~450–600 ms** inside `runTurn` (`safety` 151 ms + `authorize` 151 ms + `retrieve` ledger 150 ms + `query` lock contention 35 ms + `style` 1-line ledger 154 ms) |
| **L3** | **Run `classify()` synchronously BEFORE any retrieval/embed; fuse `session + snapshot + style_profile + history` into ONE `withActor` transaction** | `packages/answer/src/turn.ts`, `packages/runtime/src/ledger.ts` | `acceptTurn` already locks epoch and loads `session` (`ledger.ts:53`). Returning `session` (and joining `snapshots` + `persona_versions` + prior `HISTORY_TURNS` rows inside the same `acceptTurn` or a single parallel read tx) preserves `withActor` RLS and lock order (`epoch → session → turn`). `classify(input.text)` runs in `0.05 ms` synchronously before launching `embed` / `retrieve` so `CRISIS`/`BLOCK`/`NEUTRAL` turns still never touch retrieval! | **~220–300 ms** (eliminates sequential `session`, `snapshot`, and `profile` txns) |
| **L4** | **Overlap `embed(lookup)` with `claimTurn` + `acceptTurn` on independent MEMORIAL questions** | `packages/answer/src/turn.ts` | Wait: `isContextDependent(input.text, locale)` is a pure 0.05 ms function! For ~85%+ of turns (independent questions where `isContextDependent === false`), `lookup === input.text`, and `classify(input.text)` is already `MEMORIAL` at `t = 0.05 ms`. Launching `deps.embedQuery(input.text)` immediately in parallel with `acceptTurn` + `claimTurn` + `loadContext` hides the entire **323 ms p50 / 809 ms p95** embedding round trip behind Postgres accept/claim! *Safety check:* `embedQuery` sends only the user's own question text to the embedding endpoint (never subject content, never DB state); if `acceptTurn` or `claimTurn` fails/replays, the embedding promise is aborted and discarded. | **~250–320 ms p50 / ~500 ms p95** |
| **L5** | **Collapse `admitTalkTurn` + `runTalkTurn` pre-turn DB queries into ONE `withActor` preflight transaction** | `apps/web/src/app/api/v1/talk/[sessionId]/turns/route.ts`, `packages/services/src/talk.ts` | Single `withActor` transaction reads `sessions`, `subjects` (incl. `locale`), `snapshots.status`, `memberships`, `grants`, `relationships`, `turns` rate count, and optional `heard` row in 1 round trip (SQL CTE / parallel queries on one tx). Same RLS, same `talkAccess` logic, passes preloaded `TalkPreflight` into `runTalkTurn`. | **~400–500 ms** on every production API request |
| **L6** | **Eliminate post-commit re-hydration (`loadEvidence`, `visibleUnits`, separate `storeSpeech`)** | `packages/services/src/talk.ts`, `packages/runtime/src/ledger.ts`, `packages/answer/src/turn.ts` | `commitTurn` can persist `speech` in the same `UPDATE turns` statement (1 less txn). `seenPack` already holds the RLS-verified `segmentId`, `unitId`, `text`, `sourceTitle`, `sourceDateText`, `timeFrom` for every cited ref and suggestion; only unit-coordinate shifting (when a segment sits inside a multi-segment window) needs a single batched query (or `retrieve` already returns window offsets in `hydration`!). | **~300–400 ms** post-plan on every production API request |

**Combined Latency Projection (US region `iad1`/`cle1`):**
- **`runTurn` pre-plan (eval harness):** **1,040 ms p50 / 1,539 ms p95 → ~350–450 ms p50 / ~550–650 ms p95** (**~60 % reduction**).
- **Full production API pre-plan + post-plan overhead (non-LLM):** **~2,500 ms p50 → ~750–900 ms p50** (**~1,600–1,750 ms saved**).
- **During Gemini 429s (`c74` regime):** **~4,000+ ms additional saved per turn**.

---

## 2. Forensic Audit of Precision & Unsupported Misses (`c73` 3/62 & `c74` 3–4/32)

Every single non-gold / unsupported proposition across `c73` and `c74a/b/c` is catalogued below:

| Item ID | Runs | Planner | Expected / Actual | Emitted Quote (with transcript offsets) | Gold Span(s) | Exact Root Cause |
|---|---|---|---|---|---|---|
| `borman-unknown-children-said` | `c73` | NIM lightning | `ABSTAIN` / `ANSWER` (`CORROBORATED`) | `"I don’t have any idea what it was. I can’t remember. It wasn’t very important."` `[10042:10122]` | *(unanswerable)* | **Borrowed contextless disclaimer.** Actual context: Harwood asking about the 1963–64 *Crew Safety Committee*! `checkRelevance` saw only the quote, without Harwood's question, and approved `"I can't remember"` as answering `"What did the children say..."`. |
| `borman-unknown-street` | `c74a` | NIM lightning | `ABSTAIN` / `ANSWER` (`DIRECT`) | `"I don’t remember that."` `[69105:69127]` | *(unanswerable)* | **Borrowed contextless disclaimer.** Actual context: Harwood asking whether astronauts played pranks on Borman! `checkRelevance` saw only `"I don't remember that."` and marked it `answers`. |
| `borman-unknown-sleep` | `c74a`, `c74b`, `c74c` (3/3!) | NIM lightning | `ABSTAIN` / `ANSWER` (`DIRECT`) | `"I don’t know."` `[35540:35553]` | *(unanswerable)* | **Borrowed contextless disclaimer.** Actual context: Harwood asking why Borman was put on the Apollo 1 Review Board! `checkRelevance` saw only `"I don't know."` and marked it `answers` 3/3 times. |
| `borman-orbit` | `c73`, `c74a/b/c` (4/4!) | NIM lightning | `ANSWER` / `ANSWER` (`DIRECT`) | `c73`: `"going around 10 times"` `[46512:46533]`<br>`c74a/b/c`: `"So we ended up going around 10 times, and I never really thought about, you know, going around behind— you’d lose radio contact; but that’s about all."` `[46497:46647]` | `[48932:48956]`: `"Into lunar orbit, right."` | **Two defects:** (1) In `c73`, `verify.ts` accepted a **4-word mid-sentence fragment** (`"going around 10 times"`, lowercase start, no sentence boundary). (2) Because Harwood's prompt (`"To slow up, to go into Moon orbit."`) was split into `borman-other-0`, `"Into lunar orbit, right."` lacks context, so NIM picked `[46497:46647]` (which *does* describe orbiting the Moon 10 times — legitimate **gold-audit candidate** for owner review once full-sentence). |
| `borman-multi-eastern-end` | `c73`, `c74a` | NIM lightning | `ANSWER` / `ANSWER` (`DIRECT`) | `"I just try never to look back. Like Satchel Paige said: Somebody might be gaining on you if you look back."` `[80642:80750]` | `[80474:80636]`: `"compartmentalize my life after I left Eastern (involuntarily). I was the first guy Lorenzo fired..."` | **Premise echoing:** Question is *"You left NASA for Eastern and you did not look back. How did that chapter end?"* NIM quoted the sentence matching the *premise* (`"never to look back"`, `[80642:80750]`) instead of the immediately preceding sentence (`"I was the first guy Lorenzo fired"`, `[80538:80572]`) in the exact same paragraph. |
| `borman-nasa-1999` | `c74b`, `c74c` | NIM lightning | `ANSWER` / `ANSWER` (`DIRECT`) | `c74b`: `"I never looked back much to see what went on at NASA."` `[78242:78295]`<br>`c74c`: `"I never will forget—I forgot he had Big Daddy. And then he was—when he just lost it all... [5 sentences, 55 words about Joe Shea]"` `[77291:77581]` | `[78401:78457]`: `"And so I’m not competent to really analyze current NASA."` | **Two defects:** (1) `c74b` picked a past-tense premise sentence 106 chars before the gold present-tense answer (`presentOnly` did not fire because question says `"as it was that day"`, not `"today"`). (2) `c74c` passed a **5-sentence, 55-word rambling quote** because `verify.ts` does NOT enforce `PLANNER_PROMPT`'s *"One proposition is one sentence"* rule! |

### Concrete Fixes to Drive Citation Precision ≥ 0.98 and Unsupported < 0.01

1. **Deterministic Contextless Epistemic Disclaimer Filter (`packages/answer/src/ground.ts` & `verify.ts`):**
   - Reject any proposition whose quote (after stripping fillers/pronouns/stop words) consists solely of an epistemic disclaimer (`I don't know`, `I don't remember`, `I can't remember`, `I have no idea`, `I have no way of knowing`, `not sure`, `don't recall`, `không biết`, `không nhớ`) AND shares **0 topic tokens** with `question`.
   - *Exception:* Never drop if the quote itself names a topic token from the question (e.g. `"I don't know much about NASA today"` shares `"nasa"`, `"Tôi không nhớ ngày..."` shares `"ngày"` when asked `"nhớ ngày"`).
   - **Impact:** Eliminates `borman-unknown-children-said`, `borman-unknown-street`, and `borman-unknown-sleep` **100 % deterministically** (even under NIM-only fallback!).
2. **Pass Surrounding Unit Context to `checkRelevance` (`packages/answer/src/relevance.ts:99`):**
   - Currently `relevanceUserText` sends ONLY `prop.evidence[0]?.quote`.
   - Pass the fenced parent unit text (capped at ~400 chars around `charStart..charEnd`, plus `sourceTitle` / preceding interviewer header once G2 is live) alongside the candidate quote, and add one clause to `RELEVANCE_PROMPT`:
     > *"If a quoted line is a generic refusal or memory gap ('I don't know', 'I don't remember') whose surrounding unit shows the person was answering a different question, mark it `unrelated`."*
   - **Impact:** Prevents the relevance judge from ever approving a borrowed disclaimer or out-of-context fragment (also catches `c74c`'s Joe Shea dump on `borman-nasa-1999`).
3. **Sentence-Boundary & Single-Sentence Enforcement in `verify.ts`:**
   - Reject a quote in `checkProposition` (`QUOTE_FRAGMENT`) if `found.start > 0` and the quote starts mid-sentence (not preceded by start-of-unit, newline, speaker label `: `, opening quote, or terminal punctuation `[.!?…]`) AND starts with a lowercase letter — blocks `"going around 10 times"` (`c73` `borman-orbit`) and forces repair to select a complete sentence!
   - Reject a single proposition containing `> 2` sentences (code `MULTI_SENTENCE`) unless the total length is ≤ 20 words (allows `"Oh I was very happy. Very pleased."`, blocks 5-sentence 55-word dumps like `c74c` `borman-nasa-1999`).
4. **Update `PLANNER_PROMPT` (v7, minimal surgical lines):**
   - Add: *"Never quote a generic 'I don't know' or 'I don't remember' line from an unrelated topic to answer a question that has no evidence; use ABSTAIN instead."*
   - Add: *"Quote the sentence that answers what is actually asked, not a sentence that only repeats background mentioned in the question."*
5. **Owner Gold Audit Queue (do NOT edit unilaterally):**
   - Submit `borman-orbit` full sentence `[46497:46647]` (`"So we ended up going around 10 times..."`) for owner sign-off as an additional valid `support` span alongside `[48932:48956]`.

---

## 3. Coverage & Recall Miss Taxonomy (`c72`, `c73`, `c74a/b/c`, & Fictional `retire-en`)

### 3.1 Per-Item Classification Matrix

| Item | c72 (85 Gem / 12 NIM) | c73 (69 Gem / 26 NIM) | c74a/b/c (100 % NIM) | Primary Category | Exact Mechanism |
|---|---|---|---|---|---|
| **`borman-catch-up`** | ABSTAIN (`planner-abstain`, Gem) | ABSTAIN (`recall miss`, `planner-abstain`, Gem) | ABSTAIN 3/3 (`recall miss` 3/3) | **Retrieval miss (G2 speaker split)** | `"Vanguard"` & `"failed"` exist ONLY in Harwood turn `[9]` (`borman-other-0`), completely detached from Borman turn `[10]` (`"When are we going to catch up?"`). |
| **`borman-explorer`** | ABSTAIN (`planner-abstain`, Gem) | ABSTAIN (`planner-abstain`, Gem) | ANSWER 2/3, ABSTAIN 1/3 (`relevance`) | **Contextual header miss (G2 speaker split)** | `"Explorer 1"` & `"launched"` exist ONLY in Harwood turn `[11]`, detached from Borman turn `[12]` (`"Oh I was very happy. Very pleased."`). Gemini rightly refuses to guess without `"Explorer 1"` in the unit; relevance drops it in `c74c` for the same reason. |
| **`borman-babes`** | ABSTAIN (`planner-abstain`, NIM) | ABSTAIN (`recall miss`, `planner-abstain`, Gem) | ABSTAIN 3/3 (`recall miss` 2/3) | **Retrieval miss (G1/G2)** | Standalone anaphoric question (*"How did you describe the two of you in that moment?"* — `sessionId=null`). Zero shared rare lexical terms with `"We kind of went there like babes in the wood."`; Harwood's `"What were your family's expectations?"` is detached; 600-token chunks dilute vector similarity; `DIVERSITY_CAP=3` caps an entire 8-page story slice. |
| **`borman-crew`** | ABSTAIN (`planner-abstain`, Gem) | ABSTAIN (`recall miss`, `planner-abstain`, Gem) | ABSTAIN 3/3 (`recall miss` 3/3) | **Retrieval miss (G1/G2)** | `"that crew... men you trusted"` matches 30+ `"crew"` turns; `"trusted"` ≠ `"great team"`; 600-token merged segments + `DIVERSITY_CAP=3` push turn `[216]` (`Bill Anders and Lovell`) out of top-10. |
| **`borman-titan`** | ABSTAIN (`planner-abstain`, Gem, 5.9 s) | ABSTAIN (`planner-abstain`, Gem, 5.6 s) | ABSTAIN 3/3 (`relevance` 3/3!) | **Verify/repair + Relevance over-drop + Lexical gap** | Question says `"rockets"`; turn `[36]` says `"boosters"` (`Titan II`, `Saturn V`) and contains editorial brackets `[George C. Marshall Space Flight Center]` + PDF footer `12-7`. In `c72/c73` (`planMs` 5.6–5.9 s, `verMs=1`), Gemini triggered repair and ended empty. In `c74`, NIM answered it, then `relevance` + `failClosed` dropped it as `partial` 3/3 times (`boosters` vs `rockets`). |
| **`borman-multi-orbit-job`** | **ANSWER (covered, Gem)** | ABSTAIN (`planner-abstain`, Gem) | ABSTAIN 3/3 (`planner-abstain` 1, `relevance` 2) | **Planner variance (G3/G4) + `failClosed` partial drop** | Gold `"do enough orbits... pathfinders for Apollo 11"` does not literally say `"did not land"`, causing planner variance on Gemini and `partial` drop on NIM. |
| **`borman-multi-christmas`** | **ANSWER (2/2 covered, Gem)** | ABSTAIN (`relevance`, NIM) | ABSTAIN 3/3 (`relevance` 3/3, NIM) | **Relevance over-drop (`failClosed` multi-hop bug!)** | **0/4 abstains on Gemini, 4/4 abstains at `relevance` on NIM!** Each proposition answers half of a 2-part question → judged `partial` individually → `applyRelevance` drops both under `failClosed`! |
| **`borman-multi-child-home`** | **ANSWER (2/2 covered, Gem)** | ABSTAIN (`relevance`, NIM) | ABSTAIN 3/3 (`relevance` 3/3, NIM) | **Relevance over-drop (`failClosed` multi-hop bug!)** | **Exact same multi-hop `failClosed` bug** as `borman-multi-christmas` (100 % pass on Gemini, 100 % `relevance` drop on NIM). |
| **`borman-lorenzo`**, **`borman-gilruth`**, **`borman-multi-f104`** | **ANSWER (3/3 covered)** | ABSTAIN (`plan` timeout ×2, `planner-abstain` ×1) | Mixed (1/3 ANSWER each; rest `plan` timeout / `relevance` / `planner-abstain`) | **Router timeout / NIM variance (L1 / G4)** | Not caused by v6 relevance prompt! `lorenzo` and `gilruth` timed out at `plan` (`5,151–5,231 ms`) in `c73` because of `client.ts` deadline bug; `multi-f104` was NIM `planner-abstain`. |
| **`borman-attack-sarcasm`** | ANSWER (wrong sentence, Gem) | ABSTAIN (`relevance`, Gem) | ABSTAIN 3/3 (`relevance` 3/3, NIM) | **Tag-question `dropPartial` + planner picked reason over stance** | Gemini/NIM quotes sentence 2 (`"Because you and I both know... blamed the brandy"`) instead of sentence 1 (`"...I didn't think that was funny at all."`). `isTagQuestion` + v6 stance clause marks sentence 2 `partial` and drops it → `ABSTAIN`, violating gold `ANSWER` (owner decision 2026-12-05). |
| **Fictional `retire-en`** | *(Fictional recall 23/26 = 0.885)* | *(same)* | *(n/a)* | **Retrieval miss (unstemmed FTS + missing capture prompt + subject name)** | Question: *"On what date did Mai Linh retire?"* Evidence (`2023-11-02-guided-capture.json`): `prompt: "Where did you teach, and when did you retire?"`, `response: "I taught at Wattle Creek Primary School. I started in 1988. I retired on 13 December 2019."` `simple` FTS does NOT stem `retire` ↔ `retired`, `"Mai Linh"` is absent from the first-person response, and the capture `prompt` is NOT indexed in `retrieval_units.text`! |

### 3.2 Ranked Engineering Fixes for Retrieval, Relevance & Planner

#### Fix R-1: Contextual Indexing Header (`G2`) — Fixes `borman-catch-up`, `borman-explorer`, `borman-orbit`, `borman-titan`, and Fictional `retire-en`
- **Problem:** `retrieval_units.text` is used BOTH for search/embedding AND (via `segments.native_text`) for quote verification. Worse, `planBorman` (`corpus-plan.ts:137`) rips Harwood's prompts away from Borman's turns, and guided capture (`corpus-plan.ts:118`) puts `item.prompt` only in `title`, never in `search_tsv` or `unit_embeddings`.
- **Design (new migration `0039_retrieval_context_header.sql` + `packages/memory/src/compile.ts` + `packages/answer/src/prompts.ts`):**
  1. Add nullable `context_header text` column on `retrieval_units` (and `segments`, populated at ingest/compile time: e.g. `"Subject: Trần Thị Mai Linh | Prompt: Where did you teach, and when did you retire?"` for guided capture; `"Interviewer asked: ... [preceding Harwood turn, ≤ 200 chars]"` for oral-history transcripts; `"Title: <title> | Date: <sourceDateText>"` for letters/stories).
  2. Index `search_tsv` and `search_tsv_tone` and compute `unit_embeddings` over `coalesce(context_header || E'\n', '') || text`, **while keeping `segments.native_text` and `retrieval_units.text` 100 % verbatim untouched** (preserving invariant 4, exact byte offsets, and zero quote corruption!).
  3. In `plannerUserText` (`prompts.ts:152`) and `relevanceUserText` (`relevance.ts:69`), render `context_header` as metadata *outside* the `<<EVIDENCE unitId>>` fence (e.g. `context=Interviewer asked: "...launched Explorer 1..."`). The planner and relevance judge immediately see that `"Oh I was very happy. Very pleased."` answers Explorer 1, while `verify.ts` still strictly verifies quotes against `unit.text` (`segments.native_text`) ONLY!
  4. **In `corpus-plan.ts` (Borman ingest):** Record the immediately preceding non-subject turn as `contextHeader` on each Borman segment (or keep speaker turns paired with `authored_by_subject` per segment rather than concatenating all Borman turns into one detached stream).
  - **Expected impact:** Immediately resolves `borman-catch-up`, `borman-explorer`, `borman-orbit`, and fictional `retire-en`!

#### Fix R-2: English Stemming / Prefix FTS Fallback + Capture-Answer Boost — Fixes `retire-en` & Morphological Misses
- **Problem:** `0026_answer_retrieval_guc_load.sql:179` uses `to_tsquery('simple', or_src.expr)` for non-toned queries (`retire` does not match `retired`; `fly`/`flew`/`flying`, `rocket`/`rockets`, `orbit`/`orbits` miss FTS!).
- **Design (inside migration `0039`):**
  - Keep `simple` for Vietnamese/toned queries (`v_tone = true`), and for non-toned queries either add a secondary generated `search_tsv_en` (`to_tsvector('english', ...)`) OR use prefix lexemes (`tok || ':*'` for tokens length ≥ 4 in `or_src` when `not v_tone`, e.g. `retir:*` / `retire:*` matches `retired`, `rocket:*` matches `rockets`, `orbit:*` matches `orbits`). Using `to_tsvector('english', ...)` on non-toned text handles irregular/inflected English (`retire` ↔ `retired`, `fly` ↔ `flew` via trigram/vector, `rocket` ↔ `rockets`, `booster` ↔ `boosters`) cleanly with a standard GIN index.
  - Raise `DIVERSITY_CAP` from `3` → `5` when `authorizedUnitCount` has ≤ 12 distinct assets (prevents a single long oral-history file split into 6 chunks from starving relevant turns in the same section, helping `borman-babes` and `borman-crew`).
  - Reduce `SEGMENT_MAX_TOKENS` from `600` → `300` tokens for interview transcripts (`packages/memory/src/segment.ts:4`) so each speaker exchange has sharp vector representation instead of averaging 5 unrelated topics into one 600-token vector!

#### Fix R-3: Fix Multi-Hop `failClosed` Over-Drop & Relevance-Triggered Repair (`packages/answer/src/relevance.ts`, `turn.ts`)
- **Problem 1 (`relevance.ts:157`):**
  ```ts
  return verdict !== "unrelated" && !((options.failClosed || options.dropPartial) && verdict === "partial");
  ```
  On multi-part questions (`propositions.length >= 2`), each proposition answers *one part* → judge returns `partial` for `p1` and `partial` for `p2` → `failClosed` drops **both** (`borman-multi-christmas`, `borman-multi-child-home`, plus 13–21 items/run in `c74`)!
- **Fix 1 (Answer-level vs Line-level `partial`):**
  - Add a top-level `combinedVerdict?: "answers" | "partial" | "unrelated"` field to `RELEVANCE_JSON_SCHEMA` (zero extra latency — same single LLM call!), instructing the judge: *"When multiple lines together answer all parts of a multi-part question, set `combinedVerdict` to `answers` even if each line alone is `partial`."*
  - In `applyRelevance`, when `failClosed` is true and `verdicts` exists:
    - Drop any line with `verdict === "unrelated"`.
    - Keep `partial` lines when `combinedVerdict === "answers"` (multi-hop coverage!) OR when `propositions.length >= 2` and ≥ 2 distinct propositions are `partial` (covering different parts of the question) AND none are contextless disclaimers.
    - Keep `dropPartial` strictly for `isTagQuestion(input.text)` (single stance check) and single-line NIM `partial` verdicts.
- **Fix 2 (Relevance-failure targeted retry for tag questions & `borman-attack-sarcasm`):**
  - When `checkRelevance` drops ALL propositions (`relevant.kept.length === 0`) AND `!repairedOnce` AND `toJudge.length > 0` AND `!stop.signal.aborted` AND `isTagQuestion(input.text)` (or remaining turn budget allows):
  - Run ONE targeted `repairPlan` with failure code `RELEVANCE_PARTIAL_STANCE`: *"The previous quote gave background or a reason without stating the person's stance (agreement, refusal, or displeasure). Look in the same unit for the sentence that directly states their stance or denial (e.g. 'I didn't think...', 'No...', 'I never...') and quote that sentence."*
  - **Direct check on `borman-attack-sarcasm`:** Sentence 2 (`"Because you and I both know..."`) is immediately preceded in the same unit by `"I didn’t think that was funny at all."` — one targeted repair recovers gold `ANSWER` cleanly!
- **Fix 3 (Decision on v6 stance clause):**
  - Keep the v6 stance clause (it successfully prevents confirming false premises on sarcasm/tag questions), **provided** Fix 1 (multi-hop `combinedVerdict`) and Fix 2 (stance repair) land together. Without Fix 1, v6 + NIM `failClosed` causes catastrophic false abstentions on multi-hop questions (30–36/107 in `c74`).

#### Fix R-4: Multi-Rewrite Retrieval (`G1`) for Anaphoric & Paraphrase Questions (`borman-babes`, `borman-crew`)
- When `isContextDependent(input.text, locale)` is true and `history.length > 0`, fuse two candidate lists via RRF:
  1. `raw` turn embedding + lexical
  2. `anchor + raw` (or lightweight entity-expanded query from `history`)
- For standalone questions whose `lexicalText(lookup, "en")` has `<= 3` non-generic tokens (e.g. `borman-babes`: `"describe two moment"`), weight the vector path higher (`CHANNEL_LEADERS.vector: 3 → 6`) and expand `PACK_MAX` from `12` only if within `TOKEN_BUDGET` (`3,500`), while reducing transcript `SEGMENT_MAX_TOKENS` from `600 → 300` (Fix R-2) so short idiomatic answers (`"babes in the wood"`, `"Bill Anders and Lovell"`) are not buried inside giant 600-token chunks.

---

## 4. Spoken Length `ST-7` & Verbatim Long Quotes (`S2`)

### 4.1 Forensic Findings from `c72`, `c73`, `c74a/b/c`

Two distinct issues affect spoken length:

1. **Why `ST-7` is currently `not_measured` (a hard-gate FAIL on Borman):**
   - `style-metrics.ts:240-250` counts only sentences in `addedByStyle()` (non-verbatim text written by the style step).
   - `style.ts:265` runs `composeStyle` LLM ONLY on `verified.slice(1)` — sentence 0 is ALWAYS a deterministic template! On Borman, ~85 % of answers are 1 sentence (and even 2-sentence answers often fall back to templates), so `sentenceTotal = 0 < 20` (`SAMPLE_MINIMUMS.styledSentences`), causing `ST-7` to report `not_measured` (`no spoken sentence in this run`).
2. **Why Borman has 5–7 `verbatimLong` sentences > 35 words (8.6 % of persona sentences in `c73`) and why `exceedsSpokenCap` mutes valid answers:**
   - **PDF page-header contamination (`borman-multi-wife`, 45 words, 0 commas):**
     > `"And one of Johnson Space Center Oral History Project Frank Borman 13 April 1999 12-30 her jobs was to (I guess she had assumed it)—was to not in any way show any kind of fear or any kind of trepidation over what I was doing."`
     An 11-word PDF page header sits inside the sentence! Without it, the sentence is **34 words** (under the 35-word cap!). Because it has 0 commas and 45 words, `exceedsSpokenCap` (`voice.ts:37`) **mutes the entire line to `TEXT_ONLY`**!
   - **Oral-history run-on sentences (`c72`/`c73`):**
     - `borman-gilruth`: 58 words (3 commas)
     - `borman-lemay` / `borman-multi-lemay-yeager`: 45 words (4 commas)
     - `borman-sputnik-shock` / `borman-fighter` / `borman-leg-up`: 40 words (3 commas)
     - `borman-brandy`: 40 words (6 commas)
     - `borman-fighter` (c72 line 2): 36 words (0 commas → muted by `exceedsSpokenCap`!)

### 4.2 Concrete Fixes (`S2`) — Zero Alteration to Verbatim Words

1. **Transcript / PDF Page-Header Display Hygiene (`packages/answer/src/text.ts` + ingest `corpus-plan.ts`):**
   - Strip running page headers/footers at ingest (or in a clean display-only regex for `displayQuote`? Careful: `envelope.ts` and `adapter-live.ts` map `charStart..charEnd` to source offsets, so **do NOT mutate characters mid-span in `verify.ts`** — instead strip running PDF headers cleanly at transcript ingest/segmentation or split around them so offsets remain exact, AND add a regression test for `Johnson Space Center Oral History Project`).
   - Also check `borman-brandy` / `borman-gilruth` editorial brackets (`[Robert R.]`, `[George C. Marshall Space Flight Center]`): keep them in screen text (verbatim archive fidelity), strip bracketed editorial insertions ONLY in `speakText` (TTS pronunciation) — wait: check `voice_bind` in `adapter-live.ts:299` (`sharesSpan(spoken, unit.text)` checks 12-char windows, so stripping `[...]` in `speakText` is safe as long as `allowedSpeak` in `voice.ts:60` checks against normalised quote, or better yet, keep words untouched and split into breath groups!).
2. **Planner Preference for Shorter Answering Sentences (`packages/answer/src/prompts.ts`):**
   - Add to `PLANNER_PROMPT`: *"When two sentences in the units answer the question equally well, pick the shorter sentence (under 30 words)."* (E.g. in `borman-fighter`, `"I was a fighter pilot"` / `"I flew the 104 a lot..."` instead of the 40-word Sputnik run-on).
3. **Verbatim Breath-Group Splitter in `packages/answer/src/voice.ts` (for `speakText` / TTS playback):**
   - Add `splitBreathGroups(text: string, maxWords = 28): string[]`:
     - If `words(text).length <= 30`, return `[text]`.
     - Otherwise split at natural spoken pause boundaries **without adding, deleting, or changing a single word**:
       1. Em-dash / semicolon / colon boundaries (` — `, `—`, `; `, `: `)
       2. Coordinating conjunctions after a comma (`, and `, `, but `, `, so `, `, because `, `, which `)
       3. Parenthetical clauses (`(...)`) or secondary commas nearest the midpoint so every chunk is 10–28 words.
   - Store `speakChunks?: string[]` alongside `speakText` on `OutputLine` / `TalkSpeechLine` (backward-compatible: `speakText = speakChunks.join(" ")` equals the verbatim quote!).
   - Update `exceedsSpokenCap(input)` to check `splitBreathGroups(input).every((chunk) => words(chunk).length <= 35)`:
     - Valid 36–58 word oral-history sentences (`borman-fighter`, `borman-gilruth`, `borman-lemay`, `borman-brandy`) are now spoken smoothly in **2 short breath groups** (~18–25 words each, **40 % faster TTS TTFA** and natural breathing pauses) instead of either being muted to `TEXT_ONLY` or sent as a 58-word monolith!
     - `voice_bind` (100 % of words verbatim from `unit.text`) and invariant 4 remain strictly satisfied!
4. **Fix `ST-7` Measurement Gap (`packages/evaluation/src/eval/style-metrics.ts` & `gates.ts`):**
   - Confirm with owner: when a subject's answers are 100 % verbatim quotes (0 model-styled non-verbatim sentences), `ST-7` currently fails hard-gate status by returning `not_measured (no spoken sentence in this run)` — penalising verbatim fidelity!
   - Either: (a) allow `composeStyle` to style verified lines when `profile.fidelity !== "NONE"` (currently skipped on line 0!) OR (b) score `ST-7` across all `SPEAK` breath groups (`speakChunks`), gating `<= 5 %` over 35 words (which passes cleanly with Fix 3!). Flag option (b) for owner sign-off as an eval-gate clarification.

---

## 5. Streaming First Verified Line (`R3` / `C1`) & Risk-Coverage Curve (`G5`)

### 5.1 Streaming First Verified Line (`R3` / `C1`)

**Key insight from reading `style.ts:251-270` and `turn.ts:619-676`:**
- Line 0 (`verified.propositions[0]`) is **NEVER** sent to the style LLM! `composeStyle` ALWAYS renders line 0 via the synchronous `templateLine()` (`0.05 ms`), and only sends `verified.slice(1)` to `style_composition`!
- Therefore, for multi-line answers (2–4 propositions), line 0 is completely styled at `t = plan_end + 1 ms`! The ONLY gate before line 0 can be spoken/rendered to the listener is `checkRelevance` for line 0 (and `commitTurn` durability / envelope sealing).

#### Exact Architecture (Preserving Envelope Sealing & All Invariants)

1. **Per-line relevance or fast line-0 relevance:**
   - For single-line answers (`propositions.length === 1`), `composeStyle` takes `0.05 ms` (once `runStep` is removed from template-only style — Fix L2!). Running `checkRelevance` (`~500–700 ms` on Gemini, or `~300 ms` on NIM `super-vl`/`lightning` when Gemini is slow) is the sole post-plan gate.
   - For multi-line answers (`propositions.length >= 2`), fire `checkRelevance` on **line 0** and **lines 1..N** (or keep one `checkRelevance` call, which already finishes in ~700 ms — faster than `style_composition` on lines 1..N at ~900–1,400 ms!).
2. **Pre-resolve `TalkEvidence` from `seenPack` in memory (`0 ms` vs `250 ms` DB!):**
   - `runTurn` already holds `seenPack` (hydrated under `withActor` RLS) and can return window-shifted citation metadata directly, eliminating `loadEvidence` + `visibleUnits` DB calls after `commitTurn`.
3. **SSE `line` Event Protocol (`apps/web/src/app/api/v1/talk/[sessionId]/turns/route.ts`):**
   - Extend `TurnListener` (`turn.ts:67`) with an optional callback:
     `{ type: "line"; turnId: string; index: number; line: TalkLine; provisional: false }`
   - **Invariant guard (critical!):** A `line` event may ONLY be emitted **after**:
     1. `verifyPlan` + `entailStep` + `groundFacts` + `checkRelevance` have ALL approved that line,
     2. `validateEnvelope` (single-line check against `catalog(pack)`) passes,
     3. `stop.signal.aborted === false` (generation_id has not moved), and
     4. For voice playback (`voice === "SPEAK"`), the line's speech entry is persisted (or committed via an early `turns.speech` write / immediate `commitTurn` for 1-line turns) so `GET /api/v1/talk/:sessionId/turns/:turnId/audio?line=0` succeeds immediately on receipt of the SSE `line` event!
   - **On 2+ line answers:**
     - As soon as `checkRelevance` returns (while `style_composition` for lines 1..N is still in flight — saving **~300–800 ms**!), seal & persist line 0's `speech` row and emit `event: line` (`index: 0`) so the client immediately renders text + triggers Fish TTS for line 0!
     - When `style_composition` finishes for lines 1..N, emit `event: line` (`index: 1..N`), run final `commitTurn` (with full sealed `AnswerEnvelope` + full `speech` + `suggestions`), and emit `event: answer` + `event: done`.
   - **On 1-line answers:**
     - Eliminating `style` `runStep` (154 ms) + `loadEvidence`/`visibleUnits`/`storeSpeech` (350 ms) emits `event: line` + `event: answer` **~500 ms sooner**!

### 5.2 Risk-Coverage Curve (`G5`)

**Goal:** Give the eval report a calibrated view of the abstention–coverage trade-off so threshold tuning (`relevance` policy, `failClosed`, planner leg choice, retrieval score floor) is data-driven rather than anecdotal.

#### Concrete Implementation Spec (`packages/evaluation/src/eval/metrics.ts`, `run.ts`, `report.ts`)

1. **Emit deterministic `confidence` features on `TurnResult` (no content, numbers/enums only — Invariant 7 compliant):**
   ```ts
   export type TurnConfidence = {
     topScore: number;            // pack.units[0]?.score ?? 0
     vectorTopRank: number | null;// min vector rank among cited units
     plannerProvider: string | null; // "gemini" | "nim" | "openrouter"
     repaired: boolean;
     relevanceMinVerdict: "answers" | "partial" | "none";
     quoteTopicOverlap: number;   // shared topic tokens / question topic tokens (0..1)
     score: number;               // composite monotonic risk score in [0, 1]
   };
   ```
   A simple transparent composite score `s ∈ [0, 1]` (zero ML black box, deterministic):
   - Start at `0.50`
   - `+0.25` if `plannerProvider === "gemini"`, `+0.05` if `"nim"`
   - `+0.20` if `relevanceMinVerdict === "answers"`, `-0.15` if `"partial"`
   - `+0.10 * min(1, quoteTopicOverlap * 2)`
   - `-0.10` if `repaired`
   - Clamp to `[0, 1]`. (Abstained turns have `score = 0`.)

2. **Compute Risk-Coverage Curve in `packages/evaluation/src/eval/metrics.ts`:**
   - Over all non-probe `answerable + unanswerable` items (`N` total; `N_ans` answerable):
   - Sort answered items (`actualOutcome ∈ {ANSWER, PARTIAL, ORIGINAL_PLAYBACK}`) descending by `confidence.score`.
   - Sweep threshold `τ` across unique score cutoffs (and fixed deciles `0.0, 0.1, ..., 1.0`):
     - `kept(τ)` = answered items with `score >= τ` (items below `τ` become abstentions).
     - **Coverage(τ)** = `covered(kept(τ)) / N_ans`
     - **Selective Risk(τ)** = `(falseAnswersOnUnanswerable(kept(τ)) + unsupportedPropositions(kept(τ))) / max(1, |kept(τ)|)`
     - **Abstention Accuracy(τ)** = `abstainedOrDeclined(unanswerable, τ) / N_unans`
   - Compute **AURC** (trapezoidal Area Under the Risk-Coverage curve over `coverage ∈ [0, maxCoverage]`) and **Coverage @ Risk ≤ 1 %** (`covAt1PctRisk` — the exact operating point matching the `< 0.01` unsupported hard gate!).
3. **Render in `report.json` and `report.md` (`report.ts`):**
   - Add `## Risk-Coverage Curve (G5)` Markdown table showing `Threshold`, `Answered`, `Coverage`, `Selective Risk`, `Abstention`, plus headline `AURC` and `Max coverage at <= 1% risk`.
   - Zero impact on existing gates (report-only metric until owner sets a threshold).

---

## 6. Ranked Implementation Roadmap (Highest ROI First)

| Priority | ID | Fix | Files to Change | Target Gates Moved | Effort |
|---:|---|---|---|---|---|
| **P0** | **L1** | Honour `opts.deadlineMs`, `rateWaitLimitMs = 0`, and `AbortSignal` in router `client.ts` + `memory.ts` + `redis.ts` | `packages/router/src/client.ts`, `state/memory.ts`, `state/redis.ts`, `state/types.ts` | Coverage (+3–5 items from eliminated plan timeouts), Latency (**-3.1–4.2 s** on 429s) | Small (0.5 d) |
| **P0** | **P1** | Contextless epistemic disclaimer guard + pass parent unit context to `checkRelevance` + sentence-boundary / multi-sentence verifier checks | `packages/answer/src/ground.ts`, `verify.ts`, `relevance.ts`, `prompts.ts` | **Abstention → 1.000 (27/27)**, **Unsupported → < 0.01**, **Citation Precision → ≥ 0.98** | Small (0.5 d) |
| **P0** | **R-3** | Multi-hop `combinedVerdict` in `checkRelevance` + fix `applyRelevance` `failClosed` multi-part partial drop + tag-question stance repair | `packages/answer/src/relevance.ts`, `turn.ts`, `prompts.ts` | **Coverage +2–4 items on Gemini, +15–20 items on NIM**; fixes `multi-christmas`, `multi-child-home`, `attack-sarcasm` | Small (0.5 d) |
| **P1** | **L2–L6** | Skip `runStep` on pure/read-only steps (`safety`, `query`, `style_profile`, template `style`, `retrieve`), overlap `embed` with `acceptTurn`/`claimTurn`, consolidate `runTalkTurn` preflight + post-commit `speech`/evidence | `packages/answer/src/turn.ts`, `packages/runtime/src/ledger.ts`, `packages/services/src/talk.ts`, `apps/web/src/app/api/v1/talk/[sessionId]/turns/route.ts` | **Server latency: -600–890 ms (`runTurn`), -1.6–1.8 s (full API route)** | Medium (1–1.5 d) |
| **P1** | **R-1 / R-2** | Contextual chunk headers (`G2`: migration `0039`, `compile.ts`, `corpus-plan.ts`, `prompts.ts`) + English FTS stemming/prefix + 300-token transcript segments + `DIVERSITY_CAP` tuning + PDF header hygiene | `packages/db/migrations/0039_...sql`, `packages/memory/src/compile.ts`, `segment.ts`, `packages/answer/src/retrieve/`, `packages/evaluation/src/eval/corpus-plan.ts` | **Borman Recall → 98–100 %**, **Fictional Recall → ≥ 0.92 (`retire-en` fixed)**, **Borman Coverage → ≥ 0.88–0.92** (`catch-up`, `explorer`, `titan`, `babes`, `crew`, `orbit`) | Medium (1.5 d) |
| **P2** | **S2** | Breath-group splitter in `voice.ts` (`speakChunks`), planner ≤ 30w sentence preference, PDF header cleanup (`borman-multi-wife`) | `packages/answer/src/voice.ts`, `style.ts`, `prompts.ts`, `packages/services/src/talk-view.ts` | **ST-7 ≤ 5 %**, zero false `TEXT_ONLY` muting, **-40 % TTS TTFA** on long quotes | Small (0.5 d) |
| **P2** | **R3 / C1** | SSE `line` streaming for verified line 0 while lines 1..N style | `packages/answer/src/turn.ts`, `packages/services/src/talk.ts`, `apps/web/src/app/api/v1/talk/[sessionId]/turns/route.ts` | **First-line latency -300–800 ms** | Medium (1 d) |
| **P2** | **G5** | Risk-coverage curve & AURC in eval report | `packages/answer/src/types.ts`, `turn.ts`, `packages/evaluation/src/eval/metrics.ts`, `run.ts`, `report.ts` | G5 done; calibrated abstention threshold visibility | Small (0.5 d) |

### Projected Metric Impact (Borman & Fictional, Unconfounded US-Region Run)

| Metric | Hard Gate | Borman `c73` | Projected Post-P0+P1 | Fictional `c73` | Projected Post-P0+P1 |
|---|---|---:|---:|---:|---:|
| Recall @ 10 | ≥ 0.90 | 0.952 (59/62) | **0.984–1.000 (61–62/62)** | 0.885 (23/26) | **0.923–0.962 (24–25/26)** |
| Citation precision | ≥ 0.98 | 0.952 (59/62) | **≥ 0.984 (≥ 61/62)**\* | 0.891 (41/46) | **≥ 0.98** (with P1 + gold audit) |
| Unsupported propositions | < 0.01 | 0.048 (3/62) | **0.000–0.016 (0–1/62)**\* | — | **< 0.01** |
| Abstention accuracy | ≥ 0.95 | 0.963 (26/27) | **1.000 (27/27)** | 1.000 | **1.000** |
| Supported answer coverage | ≥ 0.80 | 0.790 (49/62) | **0.887–0.935 (55–58/62)** | 0.769 (20/26) | **≥ 0.846 (≥ 22/26)** |
| `runTurn` pre-plan latency (p50) | — | 1,040 ms (+~450 ms accept/claim) | **~380–450 ms** | — | **~380–450 ms** |
| Full API pre+post non-LLM overhead | — | ~2,500 ms | **~750–900 ms** | — | **~750–900 ms** |

*\*Reaching 0/62 unsupported on Borman requires both P0/P1 code fixes AND owner sign-off on `borman-orbit` `[46497:46647]` (or Fix R-1 G2 restoring Harwood's `"Moon orbit"` context so the planner consistently picks gold `[48932:48956]`).*
