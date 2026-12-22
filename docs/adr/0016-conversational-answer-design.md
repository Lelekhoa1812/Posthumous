# ADR 0016: Conversational answer design (draft for owner review)

Status: proposed (owner decisions on 2026-12-22 recorded below; open items listed in section 6)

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
