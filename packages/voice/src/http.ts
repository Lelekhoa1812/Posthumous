import { redact } from "@posthumous/router";
import { VoiceError, type VoiceErrorCode } from "./errors";
import type { SpeechKey } from "./keys";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface CallResult {
  response: Response;
  requestId: string | null;
}

export interface Classified {
  code: VoiceErrorCode;
  retryable: boolean;
  /** Seconds the key should rest before reuse, when the vendor says so. */
  retryAfterS: number | null;
  vendorCode: string | null;
}

const BASE: Record<SpeechKey["provider"], string> = {
  elevenlabs: "https://api.elevenlabs.io",
  fish_audio: "https://api.fish.audio",
  minimax: "https://api.minimax.io",
};

export function baseUrl(provider: SpeechKey["provider"]): string {
  return BASE[provider];
}

function authHeaders(key: SpeechKey): Record<string, string> {
  return key.provider === "elevenlabs" ? { "xi-api-key": key.secret } : { Authorization: `Bearer ${key.secret}` };
}

function retryAfterSeconds(h: Headers): number | null {
  const raw = h.get("retry-after");
  if (!raw) return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return Math.max(0, n);
  const at = Date.parse(raw);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function vendorCodeOf(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const detail = b.detail;
  if (detail && typeof detail === "object") {
    const status = (detail as Record<string, unknown>).status ?? (detail as Record<string, unknown>).code;
    if (typeof status === "string") return status;
  }
  for (const f of ["code", "status", "error"]) {
    const v = b[f];
    if (typeof v === "string") return v;
  }
  const msg = b.message;
  if (typeof msg === "string") {
    if (/reference audio/i.test(msg)) return "invalid_reference_audio";
    if (/insufficient api credit/i.test(msg)) return "insufficient_credit";
  }
  return null;
}

const QUOTA_CODES = new Set(["quota_exceeded", "insufficient_credits", "insufficient_credit", "payment_required"]);
const CAPABILITY_CODES = new Set(["missing_permissions", "voice_limit_reached", "can_not_use_instant_voice_cloning", "feature_not_available"]);
const AUTH_CODES = new Set(["invalid_api_key", "detected_unusual_activity", "unauthorized"]);
const RATE_CODES = new Set(["too_many_concurrent_requests", "system_busy", "rate_limit_exceeded"]);

export function classify(status: number, headers: Headers, body: unknown): Classified {
  const vendorCode = vendorCodeOf(body);
  const retryAfterS = retryAfterSeconds(headers);
  const out = (code: VoiceErrorCode, retryable: boolean): Classified => ({ code, retryable, retryAfterS, vendorCode });
  if (vendorCode && QUOTA_CODES.has(vendorCode)) return out("quota", false);
  if (vendorCode && CAPABILITY_CODES.has(vendorCode)) return out("capability", false);
  if (vendorCode && RATE_CODES.has(vendorCode)) return out("rate_limited", true);
  if (vendorCode === "invalid_reference_audio") return out("invalid_audio", false);
  if (status === 402) return out("quota", false);
  if (status === 401 || status === 403 || (vendorCode && AUTH_CODES.has(vendorCode))) return out("auth", false);
  if (status === 404) return out("not_found", false);
  if (status === 408) return out("timeout", true);
  if (status === 429) return out("rate_limited", true);
  if (status === 400 || status === 413 || status === 415 || status === 422) return out("invalid_request", false);
  if (status >= 500) return out("provider_error", true);
  return out("provider_error", false);
}

export interface SpeechRequest {
  key: SpeechKey;
  path: string;
  method?: "GET" | "POST" | "DELETE" | "PATCH";
  headers?: Record<string, string>;
  body?: BodyInit | null;
  timeoutMs: number;
  fetchImpl?: FetchLike;
  /** Overrides the provider host. Callers validate it first (MiniMax accepts two exact origins). */
  baseUrl?: string;
  /** Optional caller abort signal (e.g. barge-in or client disconnect). */
  signal?: AbortSignal;
}

/** One HTTP call with a hard deadline. Non-2xx becomes a VoiceError; messages carry no secrets or payload text. */
export async function speechCall(req: SpeechRequest): Promise<CallResult> {
  const fetchImpl = req.fetchImpl ?? ((input, init) => fetch(input, init));
  const ctl = new AbortController();
  let timedOut = false;
  const onAbort = () => ctl.abort();
  if (req.signal) {
    if (req.signal.aborted) {
      ctl.abort();
    } else {
      req.signal.addEventListener("abort", onAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, req.timeoutMs);
  let response: Response;
  try {
    response = await fetchImpl(`${req.baseUrl ?? BASE[req.key.provider]}${req.path}`, {
      method: req.method ?? "GET",
      headers: { ...authHeaders(req.key), ...(req.headers ?? {}) },
      body: req.body ?? null,
      signal: ctl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    req.signal?.removeEventListener("abort", onAbort);
    if (timedOut) throw new VoiceError("timeout", `${req.key.provider} timed out after ${req.timeoutMs} ms`, { retryable: true });
    if (req.signal?.aborted) throw new VoiceError("timeout", `${req.key.provider} request aborted`, { retryable: false });
    throw new VoiceError("provider_error", `${req.key.provider} network error: ${redact(e instanceof Error ? e.message : e, 160)}`, {
      retryable: true,
    });
  }
  clearTimeout(timer);
  req.signal?.removeEventListener("abort", onAbort);
  const requestId = response.headers.get("x-request-id") ?? response.headers.get("request-id");
  if (response.ok) return { response, requestId };
  const text = await response.text().catch(() => "");
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const c = classify(response.status, response.headers, parsed);
  throw new VoiceError(c.code, `${req.key.provider} ${response.status}${c.vendorCode ? ` ${c.vendorCode}` : ""}`, {
    retryable: c.retryable,
    status: response.status,
    retryAfterS: c.retryAfterS,
    vendorCode: c.vendorCode,
    requestId,
  });
}

export async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new VoiceError("schema", "provider returned a non-JSON body");
  }
}
