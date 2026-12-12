# Gap and defect breakdown (2026-12-11)

Purpose: one strategic view of every open gap, grouped by area, each with its root-cause class, the gate it blocks, who can move it, and the order of work. Sources: `conversation-gap-inventory.md` (C-G1 to C-G41), `definition-of-done.md` gates, `BUILD_STATE.md`, the 2026-12-10 feature teardown (`docs/research/memorial-voice-agent-feature-teardown-2026-12.md`) and the NIM runs of 2026-12-11. Root-cause classes follow the AI-dev gap-analysis table (retrieval miss, flawed reasoning path, evaluator defect, semantic shortcut, latency, and so on). A class is marked *traced* only when a trace shows it.

## 1. Where the product stands against its gates

| Gate (definition of done) | Bar | Latest measure | State |
|---|---|---|---|
| AG-1 evidence precision | ≥ 0.98 lower bound, n ≥ 300 claims | 21/22 EN, 10/12 VI (NIM, 20 items); Borman 0.96 (n = 189) | **Not met**, and never measured at n ≥ 300 on the fictional set |
| AG-2 unsupported claims | < 1% upper bound, n ≥ 300 | judge-unsupported 0/22, 0/12 | Point value fine, sample far too small |
| AG-3 abstain on unanswerable | ≥ 0.95, n ≥ 60 per language | 20/20 EN tempting slice (v10) | Met on a slice, not at n ≥ 60 per language |
| AG-4 supported answers on answerable | ≥ 0.80, n ≥ 100 per language | 11/20 EN, 8/20 VI on NIM at 5 s; 12 to 14/20 on Gemini | **Not met** in either language |
| First audio (C-G4) | p50 ≤ 1.2 s, p95 ≤ 2.0 s | NIM path: embed 7 to 10 s, retrieve 4 to 7 s, plan up to 8 s in eval | **Not met** on the NIM path; production hit rate unmeasured |

The answer gates are the product. Everything in section 2 is ranked by how much of AG-1 and AG-4 it moves.

## 2. Open gaps by area

### A. Grounded answer quality (autonomous; highest value)

| ID | Gap | Root-cause class | Evidence | Blocks |
|---|---|---|---|---|
| A1 | Two-part questions answered by one line, which fail-closed relevance then drops (mh-09, vi-mh-16) | flawed reasoning path (planner picks one half) *traced* | both gold lines in pack; verdicts `partial combined partial`; a repair that names the code alone did not change GLM's plan | AG-4 |
| A2 | Second hop never retrieved (mh-03: "who was the card for, and when was that person born") | retrieval miss *traced* (gold in pack 1/3) | the birth line is reached only through the name found in hop one | AG-4, MR-2 |
| A3 | Planner abstains with the answer in the pack (vi-t-05, t-02, mh-06, mh-07, tm-08) | flawed reasoning path, not yet traced per item | C-G37, C-G39 | AG-4 |
| A4 | Precision under 0.98 | mixed: evaluator defect (true adjacent quotes outside strict gold, Borman audit) and real wrong-line citations (C-G38) | non-gold audit: most misses are adjacent verbatim sentences | AG-1 |
| A5 | Fragment answers rejected (sign-offs "Dear Mai Linh,", "Em của chị,") and a bare noun phrase quoted as a sentence | schema ambiguity (whole-sentence rule) | C-G37 kinship slice | AG-4 |
| A6 | Vietnamese trails English by 3 to 6 items in 20 | several of the above plus cross-lingual lines (EN question, VI evidence) | mh-09 answer line is Vietnamese | AG-4 per language |
| A7 | Same-name trap ("I am Minh Đức … not Minh Khang") | flawed reasoning path | C-G37 | MR-5 |

### B. Latency and provider resilience (autonomous)

| ID | Gap | Class | Evidence |
|---|---|---|---|
| B1 | (A/B 2026-12-11, NIM only: 400 ms vs 8 s embed deadline cost EN 2 and VI 1 covered items, VI gold in pack 42/44 vs 44/44; small on this 88-unit fixture, larger archives untested) Query embedding (NIM `nemotron-3.5-embed-8b`) measured 0.9 to 8.6 s against the 400 ms production deadline, so most production turns likely retrieve by keyword only | latency; probable silent recall loss, worst for Vietnamese questions over English stories (keyword 46.6 vs dense 76.6 Recall@100 in MKQA) | direct probe 2026-12-11; A/B `EVAL_EMBED_MS=400` vs `8000` running; production hit rate needs the latency report (owner OK) |
| B2 | Gemini free quota spent: every turn rides the NIM chain | provider dependency | C-G39, C-G41; GLM queue 2 to 19 s |
| B3 | Two NIM keys return 401 (7 and 9) | configuration | owner action: replace or remove |
| B4 | Eval runs die on Neon `ECONNRESET` and timeouts | eval infrastructure | two English runs lost 2026-12-11; needs retry on the eval's read path |
| B5 | "NIM-only" eval runs were not NIM-only: the eval's `.env` loader refilled Gemini keys the shell had unset | eval infrastructure; invalidated earlier NIM-only comparisons | http-stats showed `generativelanguage.googleapis.com` calls; fixed with `EVAL_DROP_PROVIDERS` |

### C. Measurement fidelity (autonomous; makes A measurable)

| ID | Gap | Class |
|---|---|---|
| C1 | Runs are 20 items; gates need n ≥ 100 answerable per language and n ≥ 300 claims | under-powered evaluation |
| C2 | Strict gold spans count true adjacent quotes as wrong | evaluator defect (owner decides promotions) |
| C3 | No per-item stage attribution in the trace until today | trace gap; fixed in this pass (`stage` in `trace.jsonl`) |
| C4 | Run-to-run variance of 1 to 2 items in 20 on the same code | stochasticity; needs repeated trials before accepting a change |
| C5 | **Fixture-fitted grounding rules in production code.** `packages/answer/src/ground.ts` (added 2026-12-02) answers some eval questions by matching exact fixture sentences, overriding or replacing the planner: `attribution` ("These words are Helen Carter's"), `honorific` ("Tôi gọi Hòa là chồng"), `dayGap` ("Tôi không nhớ ngày"), `sameTime` (timestamp "10:15:11", "nephew", "Minh Đức"), `writtenOn` (year "1990", "Written by"), `namedBirth` ("Cháu sinh ngày"), and `sundayLunch` ("Sunday lunch is for"). Their own test says they answer "when the fake planner abstains". | eval overfitting: coverage figures since 2026-12-02 are partly produced by these rules, and on a real archive a coincidental match can override a correct plan. `sundayLunch` removed 2026-12-12 (C-G44). **Closed 2026-12-12 (C-G45, owner decision):** the other six measured NIM-only on the 23 items that trigger them, 2 rounds per arm: coverage 15/16 with them, 11/16 without; judge-unsupported 0 in both arms. Without them, forwarded_message-en and third_party_story-vi abstain 2/2 (planner declines); day-unknown and overlapping_conversation answer in full where gold expects PARTIAL. No wrong answer either way, so all six were removed. The two lost items are now planner work (C-G45 open). |

### D. Conversation experience around the answer (partly autonomous)

| ID | Gap | Source | Who |
|---|---|---|---|
| D1 | Text-mode grounding regression suite not built | C-G36 adopt-now | autonomous |
| D2 | Chat experience audit: 16 findings, CX-01 to CX-16 (`research_notes/talk-room/chat-experience-audit-2026-12-11.md`) | static audit (this pass) | see below |
| CX-01 | A provider failure or deadline was told to the family as "their stories do not mention that" | false statement about the person | **fixed this pass**: retrieval deadline, no plan, and a judge with no verdict now say the stories could not be searched just now |
| CX-02 | The thinking cue plays in the memorial voice with no visible AI label (ADR 0007 rule 5) | compliance | **fixed this pass**: the status line carries the label while the cue plays |
| CX-03 | No "continue where we left off"; Start again wipes the screen; fixed 30-minute session TTL | experience | owner: history retention |
| CX-04, CX-05, CX-09 | Stop is not bound to a request id; a dropped connection or screen lock cancels the answer with no resume; no "Ask again" after Stop | correctness and experience | autonomous; next UI pass |
| CX-06, CX-07, CX-08 | Screen reader reads every line under the voice; source sheet does not mark the cited words; auto-scroll and Stop not pinned on phones | accessibility and experience | autonomous; needs a 375 px device check |
| D3 | Wrong-answer review queue, crisis hand-off page, viewer-scoped memory, PWA | C-G36 adopt-later | owner design decisions |

### E. Blocked on the owner or a device

C-G5 echo on hardware, C-G1 and C-G6 consented labelled audio, C-G2 paid voice run, device tests for C-G9, C-G12, C-G30, C-G34 and the talk room, labelled distress set (C-G31, C-G32, C-G35), feedback counts shown to the memorial owner (C-G36). These are listed so they are not lost; this pass does not loop on them.

## 3. Order of work

1. **C3, C4, B4 first**: stage-attributed traces, repeated trials and a retry on eval reads, so every later change is judged on traced evidence rather than one lucky run.
2. **A1 and A2 together**: a two-part question is the largest single failure class on both languages. Hypotheses, one per iteration: (a) give the repair the judge's own note of what is missing: **rejected**, 0 of 6 NIM-only trials (mh-03, mh-09, vi-mh-16, twice each) changed the verdict, at about three extra model calls a turn; (d) keep a lone partial line as a partial answer with the gap line: **shipped (C-G43)**, EN 13 to 14 and VI 11 to 13 of 20 with precision held; (b) a second retrieval hop by code on the names in the first-hop lines, no extra model call; (c) a `parts[]` field in the plan schema, each part cited or `unknown`, checked by code. A separate decomposition call is rejected: it adds a serial model call (16.7 s per query in the published study) and cannot reach a dependent second hop. Evidence: `reports/Grounded multi part answering.md`. Accept only on repeated runs with precision held.
3. **A3**: trace each planner abstain with the answer in the pack; fix by class.
4. **B1**: confirm where embed and retrieve time goes on production before changing anything.
5. **A4 to A7, A6**: precision and Vietnamese parity once coverage stops moving.
6. **D1, D2**: regression suite for text mode, then the chat experience audit.

Each step ships on its own commit with its eval numbers in the inventory row.
