import type { FetchLike, UsageEvent, UsageSink } from "../../src/index.js";

export interface MockCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: BodyInit | null | undefined;
}

export type MockRoute = (call: MockCall) => Response | Promise<Response>;

/** Test-only fetch stub that records calls and answers from a route table. */
export function mockFetch(route: MockRoute): { fetchImpl: FetchLike; calls: MockCall[] } {
  const calls: MockCall[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => {
      headers[k] = v;
    });
    const call = { url: input, method: init?.method ?? "GET", headers, body: init?.body };
    calls.push(call);
    return route(call);
  };
  return { fetchImpl, calls };
}

export function mockUsageSink(): UsageSink & { events: UsageEvent[] } {
  const events: UsageEvent[] = [];
  return {
    events,
    async record(e) {
      events.push(e);
    },
  };
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function audio(bytes = 2048): Response {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { "content-type": "audio/mpeg" } });
}

/** Fake keys with the vendors' shapes; never real secrets. */
export const TEST_ENV: Record<string, string> = {
  ELEVENLABS_API_KEY_1: `sk_${"a1".repeat(24)}`,
  ELEVENLABS_API_KEY_2: `sk_${"b2".repeat(24)}`,
  FISH_AUDIO_API_KEY_1: `sk-test-${"c3".repeat(20)}`,
  FISH_AUDIO_API_KEY_2: `sk-test-${"d4".repeat(20)}`,
};

export function keyOf(headers: Record<string, string>): string {
  return headers["xi-api-key"] ?? (headers.authorization ?? "").replace(/^Bearer /, "");
}
