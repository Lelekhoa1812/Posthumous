export type VoiceErrorCode =
  | "not_configured"
  | "exhausted"
  | "auth"
  | "quota"
  | "rate_limited"
  | "capability"
  | "invalid_audio"
  | "invalid_request"
  | "wrong_language"
  | "not_found"
  | "provider_error"
  | "timeout"
  | "tts_truncated"
  | "speaker_verifier_unavailable"
  | "schema";

export interface VoiceErrorOptions {
  retryable?: boolean;
  status?: number | null;
  retryAfterS?: number | null;
  vendorCode?: string | null;
  requestId?: string | null;
}

export class VoiceError extends Error {
  readonly code: VoiceErrorCode;
  readonly retryable: boolean;
  readonly status: number | null;
  readonly retryAfterS: number | null;
  readonly vendorCode: string | null;
  readonly requestId: string | null;

  constructor(code: VoiceErrorCode, message: string, opts: VoiceErrorOptions = {}) {
    super(message);
    this.name = "VoiceError";
    this.code = code;
    this.retryable = opts.retryable ?? false;
    this.status = opts.status ?? null;
    this.retryAfterS = opts.retryAfterS ?? null;
    this.vendorCode = opts.vendorCode ?? null;
    this.requestId = opts.requestId ?? null;
  }
}

export function isVoiceError(e: unknown, ...codes: VoiceErrorCode[]): e is VoiceError {
  return e instanceof VoiceError && (codes.length === 0 || codes.includes(e.code));
}
