/** One server-sent event. Data is one JSON line. No comment, no id. */
export function encodeSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** Comment heartbeat. Clients ignore it. Proxies see the stream stay open. */
export function encodeHeartbeat(): string {
  return ": ping\n\n";
}

export const TALK_HEARTBEAT_MS = 10_000;

/**
 * Turn route budget. Today's plan p95 is about 15s.
 * Stage caps can also run a repair and an entailment pass.
 * 60s leaves room for one slow provider leg and the commit.
 */
export const TALK_MAX_DURATION_S = 60;
