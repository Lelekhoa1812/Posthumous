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
