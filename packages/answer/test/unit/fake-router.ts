import type { Reply, Router } from "@posthumous/router";

export function fakeRouter(payloads: unknown[]): Router {
  let index = 0;
  return {
    async complete(): Promise<Reply> {
      const payload = payloads[index++] ?? "nope";
      if (payload instanceof Error) throw payload;
      const text = typeof payload === "string" ? payload : JSON.stringify(payload);
      return {
        text,
        json: typeof payload === "string" ? undefined : payload,
        model: "fake-model",
        provider: "fake",
        keyFp: "fake",
        finishReason: "stop",
        usage: {},
        attempts: [],
        elapsedMs: 1,
        ttftMs: null,
      };
    },
    async *stream() {
      /* tests do not stream */
    },
  };
}
