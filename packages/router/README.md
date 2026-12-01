# @posthumous/router

TypeScript port of the Prophet NIM key-pool router for Posthumous server routes.

## Transport choice

**Direct `fetch` + SSE line parser** (`src/attempt.ts`), not AI SDK `generateText` / `streamText`.

The pool must read raw HTTP status codes, `Retry-After`, `x-ratelimit-*`, and FreeRouter’s HTTP-200 error frames before classifying outcomes. AI SDK 7 wrappers tend to normalize failures into generic errors and hide headers. We still depend on `ai` and `@ai-sdk/openai-compatible` for future call sites that need a one-off compatible client, but the router hot path uses `fetch` with `maxRetries: 0` semantics enforced here.

Redis acquire uses one Upstash Lua script (`src/state/lua.ts`) so pacing, cooldown, and inflight stay atomic across Fluid instances.