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
 * Turn route budget. Stage caps sum to about 11.5 s in the worst case (retrieve 1.5, plan 2.2, repair 4, entailment
 * 0.9 twice, style 2); measured plan p95 is 1.66 to 2.20 s in region (BUILD_STATE B05) and 3 to 9 s on long packs from
 * Australia. 60 s leaves room for one slow provider leg and the commit.
 */
export const TALK_MAX_DURATION_S = 60;
