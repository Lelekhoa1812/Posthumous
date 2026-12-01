import type { FetchFn } from "../../src/types.js";

export function sseBody(lines: string[]): ReadableStream<Uint8Array> {
  const text = lines.join("\n") + "\n";
  return new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(text));
      c.close();
    },
  });
}

export function jsonResponse(status: number, body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers });
}

export function sseResponse(
  status: number,
  events: string[],
  headers: Record<string, string> = {},
): Response {
  return new Response(sseBody(events.map((e) => `data: ${e}`)), {
    status,
    headers: { "content-type": "text/event-stream", ...headers },
  });
}

export function okStream(content: string, finish = "stop", usage?: Record<string, unknown>): string[] {
  const lines: string[] = [];
  if (content) {
    lines.push(
      `{"choices":[{"delta":{"content":${JSON.stringify(content)}},"finish_reason":null}]}`,
    );
  }
  const last: Record<string, unknown> = {
    choices: [{ delta: {}, finish_reason: finish }],
  };
  if (usage) last.usage = usage;
  lines.push(JSON.stringify(last));
  return lines;
}

export function makeFetch(
  routes: Record<string, (url: string, init?: RequestInit) => Response | Promise<Response>>,
): FetchFn {
  return async (input, init) => {
    const url = String(input);
    for (const [prefix, fn] of Object.entries(routes)) {
      if (url.includes(prefix)) return fn(url, init);
    }
    return new Response("not found", { status: 404 });
  };
}

// Mock keys, assembled at runtime so repository secret scanners never match a literal key prefix.
const mockKey = (n: number) => ["nvapi", `testkey${String(n).padStart(18, "0")}`].join("-");
export const TEST_KEY = mockKey(1);
export const TEST_KEY2 = mockKey(2);
export const TEST_KEY3 = mockKey(3);