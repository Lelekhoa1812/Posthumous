# ADR 0015: Gemini retrieval embeddings after the NIM embed outage

Status: accepted (owner decision, 2026-12-20: use the FreeRouter provider inventory as the substitute route). Code and migration 0056 ship together; production retrieval uses Gemini vectors only for snapshots rebuilt after that, below.

## Context

From 2026-12-20 00:30 AEDT both `nvidia/nemotron-3.5-embed-1b` and `-8b` answer HTTP 400 `DEGRADED function cannot be invoked`, and the other NIM embedding functions answer 404 or 410. OpenRouter's `:free` Nemotron embeddings sit on the same NVIDIA function and fail the same way. The evaluation swallowed the error and fell back to lexical-only retrieval: recall@10 fell from 0.98 to 0.80 and VI coverage with it. FreeRouter's `docs/EMBEDDINGS.md` (probed 2026-11-04) lists Gemini as the other working family.

## Decision

- Register `gemini-embedding-001-2048` and `gemini-embedding-2-2048` (migration 0056): `halfvec(2048)` partial HNSW index per model, the same shape as the Nemotron models, so no schema change and no mixing of vector spaces.
- Router: Gemini embeds through the native `batchEmbedContents` endpoint with `taskType` `RETRIEVAL_QUERY` or `RETRIEVAL_DOCUMENT` and `outputDimensionality: 2048`. The key travels in `x-goog-api-key`, never in the URL. Truncated Gemini vectors are not unit length, so the router L2-normalises them. Keys rotate and fail over through the existing key pool.
- `DEFAULT_EMBEDDING_MODEL_ID` is `gemini-embedding-001-2048`.
- Evaluation: the corpus cache key includes the embedding model. `EVAL_DROP_PROVIDERS=gemini` still removes Gemini from chat roles but keeps its keys for embeddings, and the relevance judge keeps its production Gemini leg (`EVAL_GEMINI_RELEVANCE=0` turns that off).

## Measured effect (VI pressure set, full20 run 1, flagged by a transient probe but complete)

Recall@10 0.9921, citation precision 0.9866, abstention 1.0, supported coverage 0.8504 (108/127), unsupported 2/149. The NIM-only runs before the outage sat at coverage 0.75 to 0.80.

## Consequences

- Existing snapshots, production included, hold Nemotron vectors. Query embedding now uses the model recorded on the snapshot (`embedQuery` takes `modelId`), so a Nemotron snapshot is queried with Nemotron (null while NVIDIA is down, so lexical-only) and a rebuilt snapshot with Gemini. A query vector from another model would otherwise score against stored vectors without any error, since the widths match. Deploying the code is therefore safe before the rebuild; production only gains the Gemini retrieval once its snapshots are rebuilt with migration 0056 applied, which needs the owner's go-ahead.
- Free-tier Gemini keys now carry retrieval traffic as well as chat. Retrieval degrades to lexical-only when every key is refused, as it did during the NIM outage; the probe in `.goal-loop` guards the evaluation against that.
