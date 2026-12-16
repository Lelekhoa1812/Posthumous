# Database egress

Egress is the bytes Postgres sends to a client. Neon counts it as network transfer, and the free plan allows 5 GB a month per project. The first project hit that cap on 2026-12-16 (5.52 GB since 2026-12-01) and every branch of it, including `test`, was paused until 2027-01-01. Storage was 0.41 GB, so the cause was transfer, not size.

Rule for every new statement: name the wide columns it can see, and do not move them to the client unless the client needs them.

## Wide columns

Anything that is a vector, a document, free text or a growing JSON blob. Sizes are measured on the fictional eval corpus on the new Singapore test branch (72 units) on 2026-12-16.

| Table.column | Type | Size | Rule |
|---|---|---|---|
| `unit_embeddings.embedding` | `vector(2048)` | 8 KB stored, 24.9 KB as text (measured, 75 rows) | Never select it. Copy inside the database (`copyPriorVectorQuery`). Only the insert of a fresh vector sends it, and that is ingress. |
| `retrieval_units.text` | text | 121 B average, 1 KB maximum | Select only for the units a turn needs (`loadHydration`, by id). |
| `segments.native_text`, `normalized_text` | text | 234 B average, 1 KB maximum, grows with long stories | Select by id. Never scan a subject's segments for text. |
| `segments.language_spans`, `quality_json`, `bbox` | jsonb | grows with segment length | Name the key, or select only where the feature reads it. |
| `claims.object_json`, `confidence_json`, `statement` | jsonb, text | small | Select by claim id. |
| `asset_versions.metadata_json` | jsonb | 189 B average | Latest version only, by asset id. |
| `snapshots.manifest` | jsonb | grows with unit count | Read once on publish. Do not poll it. |
| `turns.output_envelope`, `evidence_manifest`, `speech`, `stage_timings` | jsonb | 2 to 30 KB per turn | Select by session and sequence with a limit (`HISTORY_TURNS`). Never `selectAll` in a loop. |
| `turn_steps.output_json` | jsonb | grows with the step | Read by turn id only. |
| `session_events.payload` | jsonb | one row per event, grows with the session | Read from a cursor, never the whole session. |
| `outbox.payload` | jsonb | small | Drain with a limit (`app.drain_outbox(25)`). |
| `workflow_jobs.progress` | jsonb | grows with items | Poll a counter or state column. Merge one key on the server. |
| `exports.scope_manifest` | jsonb | grows with export size | Read on build and download only. |

Add a column to this table in the same change that adds it.

## What was wrong, and what changed

Measured with `netcount.cjs` (bytes read from `*.neon.tech` sockets) and `stmtcount.cjs` (result size per statement), fictional pressure set, warm corpus cache, two questions:

| | Database bytes (load plus 2 questions) |
|---|---|
| Before | 0.56 MB (0.37 MB for load plus 1 question, 1.06 MB for load plus 4: about 0.23 MB per question) |
| After the fixes below | 0.33 MB |

A 242-question run at the old rate is about 56 MB. Over the 62 eval runs recorded since 2026-12-01 that is a few GB before counting production traffic, which is the order of the 5.52 GB that paused the project. This is an estimate from rates, not a meter reading.

1. **A finished step read its own output back.** `runStep` stored `output_json` and then ran `returning output_json`. Every pipeline step of every turn sent the document it had just written back out (9.3 KB a call, 93 KB for two questions). It now returns `step_idx` (`markStepDone`), and `packages/runtime/test/unit/step-egress.test.ts` fails if the document returns.
2. **The eval hydrated every question twice.** The adapter ran its own retrieval before `runTurn`, which retrieves again and returns its pack. The extra retrieval ran `loadHydration` (54 KB a call). It now runs only when the turn returned no pack.
3. **Snapshot build read every prior vector back as text.** `loadPriorVectors` ran `select e.embedding::text`, so each build moved `units × 24.9 KB` out of the database (401 units is about 10 MB) only to send the same numbers back in an insert. `priorHashesQuery` now returns hashes, and `copyPriorVectorQuery` copies the vector with one `insert ... select ... returning unit_id`. `packages/memory/test/unit/snapshot-egress.test.ts` compiles both statements and fails if an embedding column returns to a select list or a `returning`.

## Hydration (changed 2026-12-17)

`loadHydration` was the largest read: 51 KB per call on a 50-unit sample, about 55% of what a question moves. Measured on a 12-question slice (`stmtcount.cjs`): hydration 61% of statement bytes (699 KB over 18 calls, 38.8 KB each after the change below), `app.retrieve_candidates` 22% (8.7 KB a call, about 92 rows), session and turn bookkeeping the rest.

1. **Rows travel as arrays.** `row_to_json` repeated every column name in every row; the key names and quoting were about half the payload. Rows now travel as `json_build_array` in the column order of `HYDRATE_*_COLS` and are rebuilt into the same objects (`rowArray`, `objectsFrom`). Same data, 51 KB to 38.5 KB (24%) on the 50-unit sample. `packages/answer/test/unit/hydration-egress.test.ts` checks the compiled SQL and the rebuild.
2. **Asset metadata is trimmed.** Hydration reads only `title`, `authorRelation` and the date precision from `asset_versions.metadata_json`; the SQL now sends only those keys (about 230 bytes an asset less).

Measured per full 242-question VI pressure run (`netcount.cjs`, all bytes from `*.neon.tech`): 29.6 MB before (v13, three runs 29.5 to 29.7 MB), 26.0 and 26.5 MB after change 1 (v14, two runs), about 12% lower. The 30% target set for this work was **not met**.

### Next candidate (needs an evaluation A/B, not done)

Unit text and the same segments' `native_text` are the same words for single-segment units, and the pack keeps 12 units of the roughly 50 hydrated. Ranking on ids first and hydrating only the top candidates would remove most of the remaining payload, but the reject-phrase and tone-collision filters read unit text before fusion, so the order of those steps decides what retrieval sees. `PER_PATH_LIMIT = 60` is deliberate (claim-dense corpora) and was left alone.

## Checked and left alone

- Retrieval candidates return `unit_id, path_name, score` and no vector (`app.retrieve_candidates`).
- `loadHydration` does not select the embedding. It is one statement per retrieval (a two-part question retrieves twice).
- Corpus load and hidden-read checks select ids and offsets only.
- Maintenance calls (`drain_outbox`, `sweep_runtime_leases`) return counters.

## Proof and measurement

Measure before and after with `NODE_OPTIONS="--require <netcount.cjs>"`, which sums bytes read from `*.neon.tech` sockets for one process. Do not run `pg_stat_statements_reset()`. Judge a change on the next full clock hour of the Neon network-transfer metric after the old code is gone.
