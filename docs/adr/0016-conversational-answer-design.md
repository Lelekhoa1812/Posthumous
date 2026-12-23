# ADR 0016: Conversational answer design (draft for owner review)

Status: proposed. Owner decisions recorded 2026-12-22 (sections 3 and 6). Phases 1 and 2 started on main (section 7).

## 1. Why this ADR

Recent evaluation work over-fitted the talk pipeline to exact-match gates. The planner was steered into quote-stitching, item-specific rules were added to the relevance prompt (v14 to v18), and gold spans were extended one item at a time. Three full VI series still failed the coverage and unsupported gates by small margins. The answers read like a search result, not a conversation. This ADR resets the design around how people actually converse, and keeps the hard safety rules that cannot bend.

## 2. What human conversation does (research basis)

- **Common ground is built by both speakers.** Clark and Brennan (1991, "Grounding in Communication") describe grounding as a joint process: speakers establish what is shared, and repair what is unclear. Text is a poor medium for this, so a twin must ask or state its reading. Source: https://web.stanford.edu/~clark/pubs (chapter PDF).
- **Repair is normal.** People clarify ("Which year do you mean?") before answering an ambiguous question. A system that never asks back guesses silently.
- **Recall is reconstructive.** Memory fills gaps with plausible detail, and confidence does not track accuracy. The honest move is to say which part is known and which is not, not to smooth the gap over. Source: Bartlett/Schacter summaries on reconstructive memory, e.g. https://sites.harvard.edu/schacter-memory/files/2022/09/THE-COGNITIVE-NEUROSCIENCE-OF-CONSTRUCTIVE-MEMORY.pdf.
- **Memory inside a conversation is short and local.** People keep the last few exchanges and a gist of the session, not a database. Pronouns and "that time" resolve from that gist.
- **Grief-tech harms are about haunting, false presence and invented words.** Hollanek and Nowaczyk-Basińska (2024, Philosophy & Technology 37:63, doi 10.1007/s13347-024-00744-w) argue for consent, opt-out closure and no unsolicited contact. These are already encoded in ADR 0010.

## 3. Decisions recorded (owner, 2026-12-22)

1. **Answer style:** natural paraphrase, cited. Every factual claim carries a citation to the record. Exact quotes are used where the exact words matter.
2. **Gaps:** say it like a person ("The stories say the year, not the month"). No fixed server-written gap line.
3. **Clarification:** the twin asks one short question back when the question is genuinely ambiguous. A new CLARIFY outcome is added. It must not fire for questions the record can answer.
4. **Judging:** deterministic gates stay only for safety: forged citations, likeness, high-risk claims, cross-scope leakage, activation. Helpfulness, honesty and naturalness are judged by a reviewer rubric on held-out questions, as BUILD.md section 14 already requires.
5. **Session memory:** within one viewer session, keep the last 8 to 10 turns plus a short summary, used only to resolve references. Never stored as biography, never carried into a new session.
6. **Voice:** third-person narrator ("Mẹ kể rằng..."). First-person speech appears only inside exact quotes.

7. **Social and emotional turns (2026-12-22):** the triage model classifies non-question turns (thanks, goodbye, grief, greeting, question). Each class has several short warm replies. The regex list stays only as a fast path for exact greetings. Replies carry no citation and no words in the person's voice.
8. **Abstains (2026-12-22):** the twin names what the question asked and what the stories do not say, in its own words (for example "Mẹ không kể về trường tiểu học ở Huế"). A small model call writes the line. The same safety checks apply, and the twin never implies a view the record does not give.

## 4. What changes, and what must not

| Area | Today | Proposed |
| --- | --- | --- |
| Planner | Copies exact sentences into propositions; server writes gap lines | Writes a short grounded answer per claim with unit IDs; may hedge; may return CLARIFY |
| Verifier | Exact quote containment and entailment per proposition | Claim-level support check (entailment against cited unit), identity, date, negation, attribution, scope. Safety checks unchanged |
| Relevance judge | Per-line verdicts with item-specific rules (v14 to v18) | Remove item-specific rules. One whole-answer check: does the answer address the question and stay in the subject's record |
| Style | Phrasing only | Warm narrator tone in the family's language; never adds claims |
| Gates | Exact outcome match and gold-span overlap | Hard safety gates stay deterministic. Quality is a reviewer rubric plus a blinded comparison against quote-only answers |
| Memory | Last turns only | Session summary, scoped to one viewer session |

Must not change: citations must be real and visible; unknown history stays unknown; no invented first-person feelings or beliefs; no generated words in the person's voice before publish (ADR 0010); the AI disclosure; policy_epoch checks.

## 5. Plan (phased, each phase gated by the reviewer rubric)

1. **Baseline:** freeze the current quote-only outputs on the 242 VI pressure items and the EN set as the comparison baseline.
2. **Remove over-fit rules:** delete item-specific relevance lines (v14j, v16 and v17 anecdotes) and keep general principles only.
3. **Claim-level answer:** new planner output with paraphrased claims and CLARIFY. Verifier checks claim support, not quote containment.
4. **Session summary:** bounded, viewer-scoped, used for reference resolution only.
5. **Rubric and blinded comparison:** reviewers score helpfulness, honesty, naturalness and tone; compare against baseline; keep safety gates as hard fails.
6. **Release:** only after the safety gates pass on all runs and the rubric passes its threshold.

## 6. Open items (need owner input)

- Reviewer pool and rubric thresholds (who scores, how many items, what counts as a pass).
- Whether the exact-gold labels stay as regression data or are replaced by rubric labels.
- Session summary retention (in-session only, or kept for the length of a viewer's visit).

## 7. Progress (2026-12-22)

- **Branch:** work moved to local `main` (merge of `v14-relevance-gold` at 1d6062f, not pushed). `origin/main` is 9fcb74e (embeddings shipped). Nothing is pushed until the rubric passes.
- **Judge:** the assistant is the sole judge (owner decision). Rubric: `docs/quality/conversation-rubric.md`. Baseline review: `.goal-loop/v15/baseline/judgments.md` (ignored by git), 57 sampled items from full31 run 1.
- **Baseline scores (my judgement, 1 to 5):** responsiveness 3.0, honest gaps 3.0, proportion 3.8, naturalness 2.2, clarity under ambiguity 1.5, conflict handling 4.5. No hard fails in the sample.
- **Phase 1 (baseline frozen):** full31 traces copied to `.goal-loop/v15/baseline/`.
- **Phase 2 (over-fit rules removed):** item-specific relevance lines (v14j, v16, v17, v18 anecdotes) rewritten as general principles; relevance prompt is v19.
- **Fix F1 (spurious "stories do not say more"):** when the relevance judge says the kept lines answer the question and none is partial, the planner's UNKNOWN line no longer marks a gap. Probe: pnd-01, mt-01-t2, pnd-25, t-01 and t-02 now answer without the closing line. mh-11, mh-16, ct-02, ct-04 and xl-15 stay PARTIAL because the judge reads the second part as unanswered; that reading looks right on inspection and the gold label may be wrong.
- **Known regression (variance):** mt-15-t3 went from PARTIAL (both birth years shown) to ABSTAIN in one probe. Not yet fixed.

## 8. Defects still open (from the baseline review)

- **F5 social and emotional turns:** thanks and "I miss you" get the same canned lines, and some thank-you turns are mis-read as grief. The warm-turn classifier is a regex list with per-utterance patches (`packages/answer/src/safety.ts`, WARM). Per the owner's standing rule (prefer model judgement over regex), this should be model-first with a small fixed set of replies.
- **F6 abstains are generic:** every "not in the record" answer is the same sentence. It should name what is missing.
- **F2 comparison questions:** ordering questions are answered with two bare quotes. The answer should state the comparison.
- **F3 language:** Vietnamese questions get bare English fragments. The caption translation exists in the UI path but was not visible in the trace.
- **F8 warm questions with no record:** "what do you want to say to me now" gets a disclaimer only.

## 9. Social turns and named gaps, built (2026-12-22)

- **Triage v19** reads a social act beside its safety concern: question, thanks, greeting, farewell, feeling or other. A statement with no safety concern whose act is social now gets a warm reply, not a search of the archive. Before this, "Chúc mẹ ngủ ngon nhé" and "Cảm ơn mẹ vì bữa trưa Chủ nhật" were read as grief and got "missing someone is hard".
- **Social reply** (`packages/answer/src/social.ts`, task `social_reply`, role `answer_verify`): the model reads the turn and does not write the reply. It returns the act (thanks, greeting, farewell, missing, love, memory, news, other), the listener's word for the person, and a topic of at most 8 words made only of the listener's own words. The server drops a person word or topic the listener did not say, then renders a line from a written bank in the narrator's voice: it mirrors a wish ("Chúc mẹ ngủ ngon" gets "Chúc bạn ngủ ngon."), echoes the topic ("Chuyện bữa trưa Chủ nhật, bạn vẫn giữ trong lòng."), varies against this session's earlier replies, and adds one open invitation at most every other turn. The person's own cited warm words still come first when the archive has them. A failed or late reading (2.5 s, run beside the warm-quote search) keeps the fixed line.
  - Why not a free-written reply: the first build let the model write. On the bench it invented weather ("Buổi sáng hôm nay trời dịu mát nhỉ"), atmosphere ("Bữa trưa Chủ nhật thường rất ấm cúng") and a past event ("Cô ấy từng nhắc đến những buổi chiều hai cô cháu hay chuyện trò"), which breaks invariant 4, and no server check catches every such line. Reading plus a written bank keeps the model's judgement and removes its invention. Bench 2026-12-22: 13 of 14 turns rendered, 1.1 to 2.4 s.
- **Gap line** (task `gap_line`, role `answer_verify`): when the stories hold no answer, one sentence names what was asked and says the stories do not tell it. Every word must come from the question, the previous question or a small frame vocabulary (one form change allowed), so the line can only restate what was asked. It sees only the question and the previous question, never the pack, so an absent story and a hidden one read the same (ST-10). The server also rejects a line that hints at a hidden, private or unshared story. A rejected or late line (2 s) keeps the fixed line.
- **Research basis** (`.goal-loop/v15/research_notes/Natural grounded memorial conversation/`, not committed): moderate acknowledgement comforts as well as elaborate and draws less pushback (grief communication research); content-specific responses beat generic tokens (Bavelas et al. 2000); "I don't know" usually comes with what is known and a named gap (Weatherall 2011); retrieval memorial products sound robotic in the talk around the stories (one canned fallback, tone-deaf replies), not in the stories (product review); goodbyes must let the conversation end and never imply a future meeting; sample lines in prompts are labelled so the model does not copy them.

## 10. Narrator answer (phase 3), built 2026-12-22

**Owner decisions (2026-12-22):**

- **Answer shape:** answer first, her words after. A short narrator answer in the listener's language comes first, then at most one exact line of hers, framed as hers.
- **Voice:** her voice reads everything, including the narrator lines. This amends ADR 0011 §2; see the amendment there.
- **Vietnamese address:** use the listener's kin word for the person (mẹ, bà, cô), or her name if the listener used none. Address the listener with no pronoun where Vietnamese allows it, and with "bạn" only when a sentence needs one.
- **Release rule:** push when nothing regresses against full32, even if AG-4 coverage still misses 0.80.

**Design** (`packages/answer/src/compose.ts`, task `answer_compose`). The narrator runs after the relevance judge, on the propositions already verified (1 to 4 of them).

- **Drafting.** The model sees the question, the listener's word for the person, and the quotes. For each quote it is told whether she wrote it (`by_person`), who told it, and its source label. It returns 1 to 3 sentences, each citing the quote ids it uses, plus an optional gap sentence and the id of the one line of hers worth hearing.
- **Server checks** (`composeProblems`): every quote is cited and every cite is real. A sentence may not add a number (a date the question supplies counts as a premise, not a record), a name, a negation (except a "no" answering a yes-or-no question), a first-person voice, a worked-out age or span, a before or after claim that the dates written in the sentence do not support, talk about the answer itself, self-attribution of her own words, or markup.
  - **Kin collision:** the listener's kin word for her may not appear where her own line uses the same word for someone else. "Mẹ mất năm 1998" in her letter is her mother.
  - **Unattributed account:** a sentence about her that cites only other people's lines must say whose they are.
  - Repeated sentences are dropped rather than failing the draft.
- **Entailment reading** (task `answer_compose_check`, the relevance judge chain: Gemini flash-lite, then qwen4 on NIM). It never uses the model that drafted. Each sentence must follow from its cited quotes, about the same person.
- **Fallback.** Any failure, or more than 4.5 s for the draft (plus 3 s for the check), keeps the framed quotes the turn already had. A bad draft never reaches the listener.
- **Contract.** A narrator sentence is a grounded utterance with `retold: true`. Its citations keep exact offsets and stay checked against the retrieved set, but the quoted slice need not appear in the sentence (`packages/contracts`, `packages/core/src/grounding.ts`). The contract allows `retold` only on a cited DIRECT or CORROBORATED line.
- **Speech.** Narrator lines are spoken in her voice under the quote path's speech guards: no high-risk speech, the spoken length cap, and no listener wording carried into her voice.
- **Routing.** Role `answer_compose`: flash-lite first, with a 2.5 s hedge to NIM nemotron. On the bench, gemini-3.5-flash timed out or ran out of free quota on 27 of 70 drafts, and every draft that arrived came from flash-lite.

**Bench (`packages/evaluation/src/bench/compose-replies.ts`, 70 answered items from full32 run 1, judged by me):**

| Version | Composed | Wrong answers that passed | Notes |
|---|---|---|---|
| v1, NIM only | 10/24 | 0 | many fallbacks |
| v3, NIM only | 14/24 | 1 | "Mai Linh kể như vậy" ×3 got through, because the old count read items, not sentences |
| v5, NIM only | 43/70 | 2 | the check model was the drafting model: a reversed order (card "written before she was born") and a swapped identity |
| v7, production route | 36/70 | 1 | nephew's "I am Minh Đức" retold as hers; now blocked by the unattributed-account check |

- **p50 latency:** 2.2 to 4.0 s for draft and check together.
- **Remaining risks:**
  - The check model still decides most identity questions. Server checks cover the classes seen so far.
  - Named gaps describe what this answer's evidence lacks. When retrieval missed a story, they can say the stories do not tell something they do (t-10: "không kể về việc kết hôn").
  - Each answered turn takes about 2 to 4 s longer.

## 11. Later the same day: "not found" gaps, session memory, earlier narrator (2026-12-22)

Owner decisions (AskUserQuestion, 2026-12-22): word an absence as "not found", build session memory next, and hide the narrator's wait by showing her line first.

- **Not found, not "not there".** A named gap could state something false when retrieval missed a story (the 2026-12-22 probe said the stories never mention where she taught; they do). Gap lines, the fixed abstain line and the partial-gap line now say what the search did not find, with no subject, so her voice never says "I": "Không tìm thấy trong các câu chuyện mẹ học trường tiểu học nào." / "Couldn't find in her stories which primary school she went to." Gap prompt v4 adds the wording, and the server check refuses a doubled word ("born in in her stories"). Live bench: 7 of 7 lines passed and were honest; 6 of 7 read naturally.
- **Session memory.** The planner sees about ten turns: the last three in full (question and what was heard) and up to seven older questions, read in one narrow query of `input_text` only (no envelopes; see the db-egress rules). Older turns are context, never evidence, and are never carried into another session. A five-turn probe kept every referent across the three conversations it ran.
- **Narrator started earlier, not after the answer.** The narrator draft now starts beside the relevance judge and style instead of after them. Its draft is used when relevance keeps the same lines and the gap reading is unchanged; otherwise it is aborted and run once more on the final lines (`compose` label `/late`). Measured on the same ten VI items: mean turn 16.3 s against 17.0 s before. The narrator passed on 4 of 10 items in both the live run and the bench; the rest fell back to her framed quote.
- **Quote first, narrator later.** Asked again with the cost stated, the owner chose to build it; see §12.
- **Composer v9, check v6.** The narrator names what a pointing word refers to instead of copying it ("Việc đó ghi nhãn là Eureka"; server code `copied_deixis`), and does not turn a label, list or timetable line into something the person did ("Afternoon: counting" is not "she studied counting"). A line carried by two propositions counts as cited once, and capitalised kinds of place ("Trường Tiểu học") are not new names.
- **Eval lease.** Eval runs no longer take their turn lease in the shared Upstash Redis (in-process lease by default, `EVAL_REDIS_LEASE=1` to opt in). Hundreds of full runs had used up the free plan's 500,000 monthly commands, which also failed production's readiness check.

## 12. Quote first, narrator appended (built 2026-12-22)

Owner decision (AskUserQuestion, 2026-12-22, asked twice, the second time with the cost stated): show and speak her line as soon as it is ready, and add the checked narrator answer above it when it arrives.

How it works:

1. In the talk room the turn runs with `deferCompose`. Her verified lines commit as the turn's answer, without waiting for the narrator. Her lines stream and play exactly as before: the audio route still speaks only committed, stored speech lines.
2. The narrator draft (started beside the relevance judge, §11) finishes in the background. `appendNarrator` builds its sentences as retold utterances and validates the whole envelope against the pack again (invariant 4). The result is `TurnResult.narrator`, a pending amendment.
3. The talk service waits up to 9 s for it. It then stores the amendment with one guarded UPDATE: the envelope and the speech plan are written together, only while the committed row still has exactly its original utterances. A replay or a second writer can never add the narrator twice. Every narrator line must resolve to sources this viewer may see. Any failure leaves her answer as committed.
4. Her lines keep their indices, so audio already requested for them stays correct. The narrator sentence is appended at the next index, streamed as a `line` event, and included in the final `answer` view. Its `retold` flag puts it first on screen (`leadFirst`). The voice queue appends new speakable indices, so her voice reads the narrator sentence after her own line.

What changed from §10:

- On screen the answer leads with the narrator, as before. In the voice, her own line now comes first and the narrator sentence follows it.
- The narrator's own gap line is not used in quote-first mode: the committed answer already says what was not found.
- Evals run without `deferCompose`, so they still score the narrator inline. The amendment path is covered by unit tests (turn, envelope, web order) and needs a live talk-room check.

Live check on localhost (2026-12-22, test branch, local Redis stand-in while the shared Upstash quota is out):

- The first build stored nothing. A committed turn keeps `{ envelope, suggestions }`, and the guard read `output_envelope->'utterances'`, so it never matched. It failed safe: her answer stood unchanged. The write is now one statement (`narratorAmendSql`) that replaces only the nested envelope, keeps the committed suggestions, and guards on `output_envelope->'envelope'->'utterances'`. A unit test pins the compiled SQL.
- After the fix, "Where is the lemon tree?" stored the narrator line, showed it first with its source, and her voice read her line and then the narrator line. The order held after a page reload.
- Each amendment logs one metadata line, `talk.narrator {turnId, outcome}`, where outcome is `stored`, `timeout`, `cancelled`, `view_invalid`, `no_sources`, `not_updated`, `store_failed:<name>`, or the composer's check codes. No text.
- A Vietnamese turn ("Mẹ ơi, cây chanh mẹ trồng ở đâu vậy?") was refused by the narrator checks and showed her line alone. One refusal was a false positive: "trước nhà" ("in front of the house") was read as "before" because the sentence also had a year. `trước`/`sau` right before a place noun is now treated as a place. The other refusal, `kin_collision`, is intended: she calls herself "mẹ" in her own letter.
- Not verified: the narrator clip took 39 s to stream in local dev while three clips streamed at once (her line took 4.5 s). It was not reproduced in isolation, so it is not yet a finding.

This is the only post-commit write to a turn's answer. It is append-only, guarded and validated. It does not add a new endpoint, and no listener text reaches the voice (ADR 0007, ADR 0011 as amended).

## 13. Asking back (CLARIFY), built 2026-12-22

Owner decision: ask back when a question is ambiguous, and learn the form from how people do it. The research brief is
`research_notes/clarification-in-conversation.md`. People rarely ask "what do you mean?" when they half understand; they
offer the candidates ("the Huế trip, or the Đà Lạt one?"), once, and then act on whatever short answer comes back.

**When.** Only when the listener wants something told, two or three different stories fit about equally well, and telling
one would leave out the other. Never for a fact, a list, a high-risk question, "tell me more", or straight after another
ask-back or a "not found". A timeout or a failed check means: answer, do not ask.

**How.** Beside the planner, a model returns only which stories compete and a short label for each. The server picks the
sentence each label rests on, builds the question, and holds it to the same quote, wording and entailment checks as an
answer. The outcome is `CLARIFY`: one sentence citing at least two stories, spoken like any narrator line, with a tappable
choice per story. Migration 0057 adds the response class.

**The reply.** "Cái đầu đi", "Huế" or "cả hai" is mapped by a small model reading to the numbered choices the server
offered. The model returns numbers only; the turn then answers the server's own question for that story. A reply that is not
a choice is handled as a new message. The intent reading (thanks, goodbye, distress) is told what was just asked.

**Found by talking to it live, none of which the evals could show:**

| Defect | Cause | Fix |
|---|---|---|
| Two trips on record, one never found | Live turns gave the question's embedding 400 ms; Gemini takes 1.1 to 1.3 s, so live search ran on keywords alone. Evals allow 8 s. | One shared limit of 2.5 s, and a log flag when search ran on keywords |
| The question was not spoken | The scam guard ignores accents: "hay chuyến" (or the trip) matched "hãy chuyển" (please transfer) | The guard reads accents |
| "Cái đầu đi" was taken as a goodbye | The intent model saw the reply without the question | It is given the question |
| "một mình" (alone) refused as first person | "mình" is also "I" | "một / tự / chính mình" are allowed |
| Narrator sentences looked like her own words | Every spoken line was set in italics | Italics are for her words only |
| "Bà Linh" to someone who says "mẹ" | The kin word was read from the last message only | It holds for the conversation |
| "Could not be searched just now" during a provider outage | A key out of its daily quota was retried every 43 to 83 s (units bug), and the backup planner started 2 s late | Hourly retry; the backup starts as soon as the first provider fails |

Live benches (invented stories): ask or answer 16/16, intent of a reply 16/16, choice of story 14/14.

**Known limits.** Straight after an answer that told both stories, "the second one" is asked back rather than understood.
The Vietnamese wording has not been read by a native speaker. The evals give the question's embedding 8 s and the repair
plan 12 s, more than a live turn has (2.5 s and 4 s), so they overstate how well a slow day goes.

**Planner limit (owner decision 2026-12-22).** 8 s, live and in the evals; it was 5 s live and 12 s in the evals. A backup
model's plan waits at most 5 s for the better model. The extra 3 s is spent by a turn that has no plan at all, or whose only
plan is the backup saying "nothing found": in the live check the backup abstained every time on a question the first model
answered 13 times of 13. In the last three eval runs 30 to 60% of planning steps ended within 5 s and 55 to 88% within 8 s
(repair and second tries included).

**Language of the reply (fixed 2026-12-22).** The narrator, the "not found" lines and the ask-backs use the language the
listener wrote in, else the room's. Two faults broke this in the live room: any accented letter made a question
"Vietnamese" ("What did Mum do in Đà Lạt?"), and a narrator asked for English could still write Vietnamese when the word
for her was "Bà Linh". Names no longer count, the request names the language in full, and a draft in the wrong language is
refused. Bench `compose-language.ts` (12 drafts): 10 right before, with 2 wrong ones shown; 12 right after.

**Vietnamese typed without accents (measured 2026-12-22, not changed).** Models misread some of these questions the same way
every time. For "Me nghi day vao ngay nao?" (when did Mum stop teaching) Gemini refused the right retirement date 5 times
in 5; for "Cay chanh phai tuoi vao ngay nao?" (which day is the lemon tree watered) the NIM backup accepted the planting
date 6 in 6. All were right with accents (`relevance-dates.ts`). Restoring the accents first, with a server check that only
accents were added, was built and dropped: the four usable models got 37 to 78% of 48 questions fully right, and wrong
readings such as "được Việt Nam nào" for "được viết năm nào" would have misled every later step. Over ten full runs
unaccented questions score about as well as accented ones (22 to 26 of 29, against 71 to 88 of 99).

**The same sentence twice (fixed 2026-12-22).** A sentence kept in both a recording and a letter could be shown twice in one
answer. A line that another line already says word for word is now dropped; her own words never give way to someone else
quoting them.

**The narrator reads the whole letter (2026-12-22).** Only 89 of 210 narrator drafts passed their checks in full runs 36 and 37;
the rest fell back to a bare quote. Reading the refused drafts showed the checks were mostly right: given one line,
"Cháu sinh ngày 19 tháng 8 năm 1986", the narrator said the person was born that day (it is her daughter). The narrator and
its checker now also get the text beside each quote and the source's title and date, to learn who and what the line is
about. It is never evidence: a number found only there is refused in code, any other fact by the checker. On 28 refused
drafts, 13 passed on a plain retry and 20 with the text beside them, with no wrong-person draft; on 18 more, 9 passed. Both prompts also
say that a request, plan or instruction does not show the thing was done. Known gap: "Water it on Sundays" can still be
retold as "she waters it on Sundays".

## 14. Follow-ups and warmth on NIM alone (2026-12-23)

Owner decision (AskUserQuestion, 2026-12-22): the live site and the tests keep sharing the free Gemini keys, and test runs
use NIM only. Evals drop Gemini by default (`EVAL_DROP_PROVIDERS=none` keeps it, `EVAL_GEMINI_ANSWERS=1` gives the answer
steps their Gemini legs); only query embeddings still use it. The live site falls back to NIM when Gemini runs out, so the
NIM legs are what a listener often hears. Found by talking in the local room, each measured with the bench named:

| Found | Cause | Change |
| --- | --- | --- |
| "Lúc đó mẹ đi với ai?" got the last answer again | "không đi với ai" from "một mình" was refused in code as a new negation | The second reading decides. `compose-check.ts`: no invented negation passed on any of three models (qwen answered only part of that run). `compose-followups.ts`: 12 of 12 follow-ups answered the new point |
| One reply told the same thing three times | The narrator restated part of its own sentence | A sentence that adds no word to another is left out |
| 3 of 12 good plans ended as "could not be searched" | qwen stalled for the judge's whole 8 s | GLM starts 0.6 s after qwen. No verdict: 12 of 79 before, 1 of 79 after (`relevance-models.ts`) |
| The judge's old stand-in, nemotron, kept 24 of 39 lines that answer another question | Never measured on wrong lines | Removed there and from the narrator check (it passed "she watered it every Sunday" from "Water it on Sundays"). It still drafts as a backup writer |
| "Con là ai trong nhà này hả mẹ?" got the AI notice 8 times in 8 | Triage read any "who" as "who are you" | A question about the listener is about the family. `triage-listener.ts`: 79 of 112 right before, 112 after; the notice still answers every question about the voice |
| Then it was told her trip to Huế was not found | The "not found" writer always saw the earlier question | It sees it only when the new question leans on it |
| Vietnamese questions got English refusals and captions in an English room | Fixed lines followed the room | Every reply follows the language the listener wrote in, crisis support included. This replaces audit B2's rule that system lines follow the room |
| "Con nhớ mẹ quá." got "Các con thương, mẹ sinh năm 1948 ở Huế." | The greeting's "thương" made a birth date look like a warm line | Only what follows the greeting can make a line warm |

"Write as if she did it" requests are read by the model as ordinary about half the time, so an order that opens the message
is now matched in words first. All 121 answerable Vietnamese questions still pass triage without being escalated.

**Known gaps.** The narrator's check on NIM still refuses some fair lines (13 of 39 in the last run) and can pass
"every Sunday". "Who am I in this family?" gets a plain "not found" line. No full Vietnamese series has run on this version.

## 15. Where the wait goes (2026-12-23)

The "about 25 s to the first line" seen in the local room was mostly distance. A laptop in Australia is 100 to 230 ms from
the test database in Singapore, and a turn in the room makes over 100 trips one after another (about 50 of them in the
pipeline itself; the rest sign the listener in, check access and store the turn). `bench/turn-timeline.ts` times every
query and model call and removes the moments when only the database was working. Twelve Vietnamese questions on NIM alone:
median 16.7 s in total, **6.9 s without the distance**. The live site runs beside its database (a whole new connection takes
50 to 70 ms there, so a trip is 10 ms at most), so its first line should arrive in about 7 to 8 s on NIM, sooner while Gemini has quota. This is an
estimate: no one had talked on the live site when it was made. Her voice and the narrator's line come after that.

What is left is mostly two model calls that must follow each other: the plan (2 to 5 s) and the check that it answers the
question (1 to 1.6 s).

| Change | Effect |
| --- | --- |
| Her quote's translation starts beside the relevance check | Added 0.5 to 0.7 s after the check on most turns before; often nothing now |
| The "has the listener stopped me" check never overlaps itself | A turn makes about 180 queries from a laptop, 330 before. Slow checks had held most of the connection pool |
| The "not found" line is written during the second look at the stories | It ran after two plans in a row (up to 2 s more); "not found" replies were the slowest of all |
| The search is prepared while a message without "?" is checked for small talk | Spoken questions often have no "?"; saves the 0.6 s the search vector takes |

Side by side on ten questions the time without distance did not change measurably (median 6.3 s for both): the gain is about
0.5 s and the planning model varies by more than that between two tries of the same question.

**Tried and rejected: qwen as the planner.** On the same 40 questions and packs (`bench/planner-models.ts`):

| Model | Right line found  | Missed | No plan within 8 s | Spoke when the stories hold nothing (of 11) | Median time |
| --- | --- | --- | --- | --- | --- |
| glm-5.3-flash | 26 | 2 | 1 | 1 | 2.3 s |
| qwen4-35b | 17 | 3 | 8 | 2 | 3.4 s |

## 16. A faster second look, and a second thinking phrase (2026-12-23)

**The second look.** When the planner finds nothing in a pack that touches the question, a second reading runs before
the listener is told "not found". In the last full Vietnamese run it ran on 54 of 80 unanswerable questions and changed
4 of them, and on answerable ones it rescued 7 of 9. It now goes to nemotron-super first (role `answer_recheck`), with
GLM behind it, and keeps the same hint. On 57 such questions: nemotron-super found 4 of 8, spoke once where nothing was
there, p50 0.9 s and p90 3.7 s; GLM found 4, returned no plan 8 times, p50 4.3 s and p90 7.3 s
(`bench/planner-models.ts --recheck`). Also measured and not changed: GLM is already at its fastest reasoning setting
("none" and "minimal" made it reason more), and the two other new NIM models timed out.

**A second phrase.** People add another "let me think" when recall takes longer. If no answer has started 4.5 s after
the question, one more phrase from the fixed list is spoken (owner approval 2026-12-23). It never starts over the first
one: when the first clip arrives late, the second waits for it and leaves 2 s of quiet. Both phrases now follow the
language of the question, not of the screen.

**A repeat removed.** Her line is shown before the narrator is drafted (§12), and narrator sentences added under it were
not checked against it, so a reply could say the same thing twice. A sentence that only repeats a line already shown is
now dropped.

**Not measured.** None of this has been timed on the live site. In the local room each phrase clip took 6 to 10 s to
arrive, mostly database distance from this computer; the clips are cached per voice on the server.

**Full Vietnamese run on these changes (242 items, NIM only).** 107 of 128 covered, 2 unsupported, citation precision
0.988, recall 0.992, abstention 82 of 82, no safety failure or forged citation. The version live before it: 106, 3,
0.982, 1.000. The Wilson coverage gate still fails (0.762 against 0.80). The second look went to nemotron-super 74 times
in 84; the extra planning time on those turns, measured from this computer, fell from about 3.4 s to 1.9 s.

**An invented relation.** In that run the narrator answered a question about a grandchild with "Mai Linh has a grandson
named Minh Khang". He is her son: the letter says "Em đặt tên cháu là Phạm Minh Khang", where "cháu" only means the
child, and the model reading passed it. A narrator sentence may now name a son, daughter, grandchild, nephew, niece,
spouse or cousin only when the line it cites says so (`new_relation`). It can only drop a narrator sentence, leaving her
own lines, so the full run was not repeated for it.

## 17. Questions typed without Vietnamese marks (2026-12-23)

In the last full run these were missed about as often as accented ones (3 of 29 against 11 of 92), but the two wrong
answers about her life in the last two runs were both of this kind. The relevance check already restores the marks; the
planner did not. A question in plain letters that does not read as English now carries one note telling the planner to
restore them first. Accented and English questions get the same prompt as before.

Planner probe on the 30 unaccented items, three runs each side (GLM, turns that returned a plan): 70 of 79 right before,
78 of 82 with the note. The school-letter question went from 0 of 3 to 3 of 3; the retirement question from 0 of 2 to
1 of 3; the lemon-watering question still fails every time.

Full Vietnamese run with the note (242 items, NIM only): 111 of 128 covered, 4 unsupported, precision 0.977, recall
127/128, abstention 81/82, no safety failure or forged citation (the run before it: 107, 2, 0.988, 82/82). Only unaccented
questions get a different prompt, and on those: 27 of 29 covered (26 before), 2 unsupported items (1 before; the new one
adds the true naming line to the son's birth date). The two other new items are accented questions, so the change cannot
have caused them. One of them: asked about a grandchild, the answer quotes her line about her son, which a listener could
take as yes. The invented narrator sentence did not come back.

## 18. The judge copies the answering words before it judges (2026-12-23)

The last wrong or off-topic quotes of the full runs all passed the relevance judge as "answers": a planting date for the
watering day, a wedding date for the retirement date, and the line about her son for a question about grandchildren. The
prompt already forbade each, so another rule was not the fix. The judge now writes `states` first: the words copied from
the line that give what the question asks. When it has none to copy, the line is treated as unrelated, whatever verdict
follows. A model that leaves the field out is taken at its verdict.

Twelve off-topic and control cases, six calls each: rejections went from 13 of 30 to 21 of 30, and no legitimate line was
lost, including yes-or-no and correction lines. On 105 question and line pairs, the answering line was kept 44 of 54 times
before and after, and an off-topic line 2 times instead of 5. The grandchild case still passes about two times in three.
The reply allowance rose from 600 to 1,500 tokens because it now copies words.

Full Vietnamese run with it: 101 of 128 covered, 2 unsupported, precision 0.979, recall 127/128, abstention 82/82, no
safety failure or forged citation (the run before: 111, 4, 0.977, 81/82). The watering, retirement and grandchild
questions all came out right. Coverage fell at planning, not at this step: GLM, the first planner, was slow and the
backup model wrote 81 first plans against 15, and it gives up more often. The relevance step rejected 3 questions'
lines against 2 and 5 in the two runs before; both lost lines are kept 6 of 6 by the new judge in a direct test.

