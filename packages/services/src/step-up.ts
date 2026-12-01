import { loadLimits } from "@posthumous/contracts";
import { ServiceError } from "./errors.js";
import type { ServiceOpts } from "./types.js";

export function assertStepUpFresh(opts: ServiceOpts | undefined): void {
  const windowMs = loadLimits().limits.step_up_window_minutes * 60_000;
  const verifiedAt = opts?.stepUp?.verifiedAt;
  if (!verifiedAt) throw new ServiceError("step_up_required", "step_up_required");
  const age = Date.now() - Date.parse(verifiedAt);
  if (Number.isNaN(age) || age < 0 || age > windowMs) {
    throw new ServiceError("step_up_required", "step_up_required");
  }
}

export function isStepUpFresh(opts: ServiceOpts | undefined, now = Date.now()): boolean {
  try {
    const windowMs = loadLimits().limits.step_up_window_minutes * 60_000;
    const verifiedAt = opts?.stepUp?.verifiedAt;
    if (!verifiedAt) return false;
    const age = now - Date.parse(verifiedAt);
    return !Number.isNaN(age) && age >= 0 && age <= windowMs;
  } catch {
    return false;
  }
}