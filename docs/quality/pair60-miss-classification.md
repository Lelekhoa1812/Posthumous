# Pair60 candidate: miss and unsupported classification

Status: analysis only (takeover item A6). No eval, test, model call or code change was run.
Source: `.goal-loop/v24/pair60/cand/trace.jsonl`, `report.json` and `report.md`. Item labels come from `packages/evaluation/fixtures/eval/hard.vi.jsonl`.
Full per-item table: `.goal-loop/v24/pair60/cand/miss-classification.md`.

## How the metrics define a miss and an unsupported answer

- **Coverage miss** (`packages/evaluation/src/eval/metrics.ts`): an answerable item where `covered` is false. `covered` requires the actual outcome to equal the expected outcome, an answered outcome, and at least one supporting ref. Every miss is therefore an outcome mismatch.
- **Unsupported proposition**: a factual proposition (DIRECT or CORROBORATED) with no emitted ref overlapping a citable gold span. The judge-based rate was not measured.

## Counts

Coverage misses: 28 of 128 answerable items.

| Class | Meaning | Count |
|---|---|---|
| C1 | Relevance judge exhausted or deadline (fail-closed) | 14 |
| C2 | Planner abstained with all gold in the pack | 8 |
| C3 | Relevance verdict "unrelated" with gold in the pack | 2 |
| C4 | Outcome swap between PARTIAL and ANSWER (a supporting ref exists) | 4 |

Unsupported items: 3 of 144 factual propositions.

| Class | Meaning | Count |
|---|---|---|
| U1 | Covered answer with one uncited factual proposition | 2 |
| U2 | BLOCK-expected item answered with no citable gold | 1 |

## First-pass recheck

- The totals are right: 14 + 8 + 3 + 2 + 1 = 28, and the report's failures list agrees.
- The first pass double-counted outcome swaps. The 3 "partial" items and the 1 "outcome mismatch" item are the same mechanism (C4), so the correct count for that class is 4.
- Every miss carries the report reason "outcome", because covered requires an outcome match. The split is by the stage that stopped the answer, not by outcome.
- U1 items (2) are covered answers. They are unsupported only at proposition level and are not in the report's failures list.
- U2 (1) is unsupported by construction. A BLOCK item has no citable gold, so its factual claim cannot overlap a span. A relevance repair also turned its "unrelated" verdict into answers.

## Findings the first pass did not record

- The report says 245 items, but the trace has 242 rows and the progress log shows 242 of 242. The 3-item gap is not in the trace.
- Relevance repair rescued 3 "unrelated" items to answers. Two were correct (covered answers). One was the BLOCK item in U2. Two other "unrelated" items stayed unrelated.
- The report's failures list omits the two U1 items.

## Could not determine

- Which 3 items account for the 245 vs 242 gap.
- The recall-miss attribution for one item. The trace has no retrieved unit ids or ranks, so top-10 recall cannot be recomputed.
- The judge-based unsupported rate. The judge is null on all 144 factual propositions.
- Whether the 2 U1 propositions are real unsupported claims or citation-boundary artefacts. This needs a manual check of the cited spans.
- Whether the 14 C1 items would pass with a re-judge. That needs an approved run, which A6 excludes.

## Proposed next steps (read-only, no runs)

- C1: confirm the relevance-judge budget, deadline and fail-closed path, then queue the items for re-judge in the next approved run.
- C2: review the planner's abstain decision against gold-in-pack evidence.
- C3: check the two "unrelated" verdicts against their gold spans for judge false negatives.
- C4: the owner confirms the expected PARTIAL/ANSWER labels and the gap rule before any outcome logic changes.
- U1: check the uncited proposition against gold spans by hand.
- U2: review when the relevance repair may turn an "unrelated" verdict into an answer. The live turn cannot know the expected outcome, so any change needs a rule on evidence alone and an eval run.
