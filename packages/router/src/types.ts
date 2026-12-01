import type { Provider } from "./catalog";

export type SchemaMode = "json_schema" | "prompt";

export type FinishReason = string | null;

export interface Message {
  role: string;
  content: unknown;
}

export interface Usage {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  cached_tokens?: number | null;
  reasoning_tokens?: number | null;
}

export interface AttemptRecord {
  model: string;
  provider: string;
  keyFp: string;
  status?: number | null;
  outcome: string;
  reason: string;
  elapsedMs: number;
}

export interface Reply {
  text: string;
  json?: unknown;
  model: string;
  provider: string;
  keyFp: string;
  finishReason: FinishReason;
  usage: Usage;
  attempts: AttemptRecord[];
  elapsedMs: number;
  ttftMs: number | null;
}

export interface StreamEvent {
  type: "delta" | "done" | "attempt";
  text?: string;
  reply?: Reply;
  attempt?: AttemptRecord;
}

export interface CompleteOptions {
  role?: string;
  chain: string[];
  messages: Message[];
  schema?: Record<string, unknown> | null;
  schemaName?: string;
  maxTokens?: number;
  temperature?: number;
  thinking?: boolean | null;
  /**
   * Bench and tests only. Role plans do not set this.
   * Gemini OpenAI-compat maps it to thinking budget or thinking level.
   * Production calls omit it, so the model default stays in force.
   */
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  deadlineMs?: number;
  signal?: AbortSignal;
  maxDispatch?: number;
  provider?: string;
  onAttempt?: (a: AttemptRecord) => void;
  budgetS?: number;
  checkpoint?: () => void;
  onWait?: (info: Record<string, unknown>) => void;
  /** Override rate-limit wait ceiling (ms). Default RATE_WAIT_LIMIT_S. Tests use 0. */
  rateWaitLimitMs?: number;
}

export type FetchFn = typeof fetch;

export interface RouterDeps {
  store: import("./state/types").RouterStateStore;
  env: Record<string, string>;
  now?: () => number;
  rng?: () => number;
  fetch?: FetchFn;
  namespace?: string;
}

export interface ShapeState {
  mode: "strict" | "json_object";
  drop: Set<string>;
}

export interface Outcome {
  kind:
    | "ok"
    | "key"
    | "retire"
    | "reshape"
    | "model"
    | "budget"
    | "cut"
    | "truncated";
  reason: string;
  reply?: Reply;
  demote?: boolean;
  invalid?: boolean;
  shape?: ShapeState;
  partial?: string;
  raw?: string;
  status?: number | null;
  detail?: string;
  hung?: boolean;
  network?: boolean;
  text?: string;
}

export interface ProviderAttemptContext {
  provider: Provider;
  key: string;
  keyFp: string;
  baseURL: string;
}