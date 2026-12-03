export type ServiceErrorCode =
  | "forbidden"
  | "invalid"
  | "conflict"
  | "not_found"
  | "idempotency_mismatch"
  | "step_up_required"
  | "rate_limited";

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  /** Extra reason codes. The message stays the primary code. */
  readonly reasons?: readonly string[];

  constructor(code: ServiceErrorCode, message: string, reasons?: readonly string[]) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    if (reasons && reasons.length > 0) this.reasons = reasons;
  }
}