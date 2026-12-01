import type { DatabaseError } from "pg";
import { ServiceError } from "./errors.js";

function pgCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err ? String((err as DatabaseError).code) : undefined;
}

function pgMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return "unknown_error";
}

export function mapPgError(err: unknown): ServiceError {
  const code = pgCode(err);
  const msg = pgMessage(err).toLowerCase();
  if (code === "42501") return new ServiceError("forbidden", "insufficient_privilege");
  if (code === "22023") return new ServiceError("invalid", "invalid_parameter");
  if (code === "23505") return new ServiceError("conflict", "duplicate");
  if (code === "23514" || code === "P0001") {
    if (msg.includes("not allowed") || msg.includes("quorum") || msg.includes("immutable") || msg.includes("terminal")) {
      return new ServiceError("conflict", "policy_violation");
    }
    return new ServiceError("invalid", "check_violation");
  }
  if (msg.includes("not found") || msg.includes("unknown subject")) {
    return new ServiceError("not_found", "not_found");
  }
  if (msg.includes("row-level security")) return new ServiceError("forbidden", "insufficient_privilege");
  if (err instanceof ServiceError) return err;
  if (err instanceof Error && err.name === "ZodError") return new ServiceError("invalid", "validation_failed");
  return new ServiceError("invalid", code ?? "database_error");
}