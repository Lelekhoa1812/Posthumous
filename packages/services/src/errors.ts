export type ServiceErrorCode =
  | "forbidden"
  | "invalid"
  | "conflict"
  | "not_found"
  | "idempotency_mismatch"
  | "step_up_required";

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;

  constructor(code: ServiceErrorCode, message: string) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
  }
}