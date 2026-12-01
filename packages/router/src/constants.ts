export const MAX_DISPATCH = 7;
export const MAX_KEYS_PER_MODEL = 3;
export const MAX_RESHAPES = 2;
export const PER_MINUTE = 30;
export const DEMOTE_S = 120;
export const RETIRE_S = 600;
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