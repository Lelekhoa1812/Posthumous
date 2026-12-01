import { embed, type EmbedOptions, type RouterDeps } from "@posthumous/router";

export const DEFAULT_EMBEDDING_MODEL_ID = "nim-nemotron-3.5-embed-8b-2048";

export type PassageEmbedder = (inputs: string[], inputType: "passage" | "query") => Promise<number[][]>;

/** Adapter over `@posthumous/router` embed. Callers inject this into `buildSnapshot`. */
export function routerEmbedder(deps: RouterDeps, modelId: string = DEFAULT_EMBEDDING_MODEL_ID): PassageEmbedder {
  return async function embedPassages(inputs: string[], inputType: "passage" | "query"): Promise<number[][]> {
    if (inputs.length === 0) return [];
    const result = await embed(deps, { modelId, inputs, inputType } satisfies EmbedOptions);
    return result.vectors;
  };
}
