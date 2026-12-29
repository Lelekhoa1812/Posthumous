import type { Reply, Router } from "@posthumous/router";

/**
 * Named test double: a router that answers every call with one canned JSON reply and never reaches a provider.
 * Use only in unit tests. Production code must never receive it.
 */
export function namedRouterDouble(json: unknown): Router {
  return {
    async complete(): Promise<Reply> {
      return {
        text: JSON.stringify(json),
        json,
        model: "named-double-model",
        provider: "named-double",
        keyFp: "named-double",
        finishReason: "stop",
        usage: { prompt_tokens: 0, completion_tokens: 0 },
        attempts: [],
        elapsedMs: 1,
        ttftMs: null,
      } as Reply;
    },
  } as unknown as Router;
}
