import type { EvidencePack } from "./types";

/** A bad query vector. A policy or scope error is not a shape error. */
export function embeddingShapeError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.message === "query embedding dimension mismatch" || err.message === "query embedding has a non-finite value";
}

/**
 * Retrieval throws when the query vector length does not match the index.
 * One retry with no vector keeps the lexical path. Other errors stay errors.
 */
export async function retrieveWithEmbedFallback(
  embedding: number[] | null,
  run: (vector: number[] | null) => Promise<EvidencePack>,
): Promise<EvidencePack> {
  try {
    return await run(embedding);
  } catch (err) {
    if (!embedding || embedding.length === 0 || !embeddingShapeError(err)) throw err;
    return run(null);
  }
}
