export const MAX_DISPATCH = 7;
export const MAX_KEYS_PER_MODEL = 3;
export const MAX_RESHAPES = 2;
export const PER_MINUTE = 30;
export const DEMOTE_S = 120;
export const RETIRE_S = 600;
/**
 * A key refused again after it was retried stays out longer each time: 10 min, 30 min, then an hour. The cap is an hour, not a day,
 * so a provider-wide refusal that clears recovers quickly; a dead key then costs one failed call an hour.
 */
export const RETIRE_STEPS_S = [RETIRE_S, 1_800, 3_600] as const;
/** Strikes are forgotten after this long without a refusal. A replaced key has a new fingerprint and starts clean. */
export const RETIRE_STRIKE_TTL_S = 172_800;

/** Seconds a key stays retired on its n-th refusal (1-based). */
export function retireSeconds(strike: number): number {
  return RETIRE_STEPS_S[Math.min(Math.max(strike, 1), RETIRE_STEPS_S.length) - 1]!;
}
export const COOL_DEFAULT_S = 10;
export const COOL_KEY_S = 30;
export const COOL_402_S = 120;
export const COOL_429_S = 30;
export const RETRY_AFTER_CAP_S = 120;
export const MAX_TOKENS_DEFAULT = 16384;
export const GLM_MIN_TOKENS = 1024;
export const STREAM_IDLE_S = 120;
export const BUDGET_S = 420;
export const ATTEMPT_BUDGET_S = 240;
export const MAX_CONTINUATIONS = 3;
export const RATE_STATUSES = new Set([429, 503]);
export const RATE_WAIT_MAX_S = 60;
export const RATE_WAIT_LIMIT_S = 1800;
export const SILENCE_DEMOTE_S = 600;
export const MAX_REPAIRS = 2;
export const REPAIR_QUOTE_CHARS = 4000;
export const NETWORK_WAIT_LIMIT_S = 300;
export const OVERLOAD_BASE_S = 30;
export const OVERLOAD_MAX_S = 300;
export const OVERLOAD_WINDOW_S = 600;
export const RESET_CAP_S = 86400;
export const BILLING_COOL_S = 3600;
/** Providers reset daily quotas at different hours (Google at midnight Pacific), so a spent key is tried again hourly, not at one assumed time. */
export const DAILY_COOL_S = 3600;
export const DEPLETED_WAIT_S = 3600;
export const MAX_TRUNCATION_RETRIES = 2;
export const TRUNCATION_TOKEN_CAP = 32768;
export const PACE_WINDOW_S = 60;

export const CONTINUE_PROMPT =
  "Your reply was cut off. Continue exactly from where it stopped. Do not repeat anything already written and do not add an introduction.";

export const REPAIR_PROMPT =
  "Your reply was not usable: {reason}. Reply again with only the JSON object the schema asks for. No prose, no code fence.";

export const LOOP_PROMPT =
  "Your reply repeated {unit} until it was cut off. Do not guess identifiers or codes by repeating a pattern. Reply again with only the JSON object, short: use a code you have seen in a tool result, or choose a step that finds it.";

export const IN_STREAM_STATUS: Record<string, number> = {
  invalid_api_key: 401,
  insufficient_scope: 403,
  model_forbidden: 404,
  model_not_found: 404,
  rate_limit_exceeded: 429,
  quota_exhausted: 429,
  upstream_unavailable: 503,
  upstream_invalid_output: 502,
  upstream_request_rejected: 400,
  unsupported_capability: 400,
  unsupported_parameter: 400,
  invalid_request: 400,
};