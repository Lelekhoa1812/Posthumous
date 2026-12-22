import {
  BILLING_COOL_S,
  COOL_402_S,
  COOL_DEFAULT_S,
  COOL_KEY_S,
  COOL_429_S,
  DAILY_COOL_S,
  RETRY_AFTER_CAP_S,
  RESET_CAP_S,
} from "./constants";
import { unimplementedKeys, isFormatError } from "./schema";
import type { ShapeState } from "./types";

const DAILY = /per[ _-]?day|daily|free-models-per-day|requests?_per_day/i;
const BILLING = /enforced_spend_limit|insufficient_quota|billing|spend[ _]limit/i;
export const BAD_KEY = /valid api key|api[_ ]key[_ ]?(not valid|invalid)|API_KEY_INVALID/i;
const RETRY_DELAY = /"retryDelay"\s*:\s*"([0-9.]+)s"/;

const PACIFIC_CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", hour: "numeric", minute: "numeric", second: "numeric" });

/** Google's daily quotas start again at midnight Pacific. */
export function secondsToPacificMidnight(nowMs: number): number {
  const part = Object.fromEntries(PACIFIC_CLOCK.formatToParts(nowMs).map((item) => [item.type, Number(item.value)]));
  return 86_400 - (part.hour! * 3600 + part.minute! * 60 + part.second!);
}

export function secondsToUtcMidnight(nowMs: number): number {
  const sec = nowMs / 1000;
  return 86400 - (sec % 86400);
}

export function headerResetSeconds(headers: Record<string, string> | null | undefined, nowMs: number): number | null {
  if (!headers) return null;
  const low: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) low[k.toLowerCase()] = v;
  const remaining = low["x-ratelimit-remaining"];
  const reset = low["x-ratelimit-reset"];
  if (reset === undefined) return null;
  if (remaining !== undefined && Number(remaining) > 0) return null;
  let value = Number(reset);
  if (Number.isNaN(value)) return null;
  if (value > 1e11) value /= 1000;
  const nowSec = nowMs / 1000;
  if (value > 1e8) value -= nowSec;
  return value > 0 ? value : null;
}

export function retryAfterSeconds(value: string | null | undefined, defaultS: number): number {
  let seconds = defaultS;
  if (value != null) {
    const n = Number(value);
    if (!Number.isNaN(n)) seconds = n;
  }
  return Math.max(0, Math.min(RETRY_AFTER_CAP_S, seconds));
}

export function rateCooldown(
  retryAfter: string | null | undefined,
  raw: string,
  headers: Record<string, string> | null | undefined,
  nowMs: number,
): number {
  const text = raw ?? "";
  if (BILLING.test(text)) return BILLING_COOL_S;
  if (DAILY.test(text)) return Math.min(DAILY_COOL_S, secondsToUtcMidnight(nowMs), secondsToPacificMidnight(nowMs));
  const reset = headerResetSeconds(headers, nowMs);
  if (reset !== null) return Math.min(RESET_CAP_S, reset);
  const m = RETRY_DELAY.exec(text);
  if (m) return Math.min(RETRY_AFTER_CAP_S * 2.5, Number(m[1]) + 1);
  return retryAfterSeconds(retryAfter, COOL_429_S);
}

export interface ClassifyInput {
  status: number;
  retryAfter?: string | null;
  raw: string;
  headers?: Record<string, string> | null;
  nowMs: number;
  hasSchema: boolean;
  shape: ShapeState;
}

export interface ClassifyResult {
  kind: "retire" | "model" | "reshape" | "key";
  demote?: boolean;
  coolSeconds?: number;
  shape?: ShapeState;
}

export function classifyHttp(input: ClassifyInput): ClassifyResult {
  const { status, raw, hasSchema, shape } = input;
  if (status === 401 || status === 403 || (status === 400 && BAD_KEY.test(raw))) {
    return { kind: "retire" };
  }
  if (status === 503) return { kind: "model", demote: true };
  if (status === 404 || status === 410) return { kind: "model", demote: true };
  if (status === 413) return { kind: "model", demote: false };
  if (status === 400 || status === 422) {
    if (hasSchema) {
      const names = unimplementedKeys(raw);
      const newNames = [...names].filter((n) => !shape.drop.has(n));
      if (newNames.length > 0) {
        return {
          kind: "reshape",
          shape: { mode: shape.mode, drop: new Set([...shape.drop, ...newNames]) },
        };
      }
      if (shape.mode !== "json_object" && isFormatError(raw)) {
        return { kind: "reshape", shape: { mode: "json_object", drop: shape.drop } };
      }
    }
    return { kind: "model", demote: false };
  }
  let cool: number;
  if (status === 429) {
    cool = rateCooldown(input.retryAfter, raw, input.headers, input.nowMs);
  } else if (status === 408 || status === 425) {
    cool = COOL_KEY_S;
  } else if (status === 402) {
    cool = COOL_402_S;
  } else {
    cool = COOL_DEFAULT_S;
  }
  return { kind: "key", coolSeconds: cool };
}