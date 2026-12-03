import { ExportScopeSchema, type ExportScope } from "@posthumous/contracts";
import { ServiceError } from "@posthumous/services";

/**
 * The export request body is optional. An empty body means the default scope. Anything else must be JSON with at most
 * a `scope` object. Unknown keys are refused, so a caller cannot slip in a storage key or a provider reference.
 */
export function parseExportScopeBody(text: string): ExportScope {
  if (text.trim() === "") return ExportScopeSchema.parse({});
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ServiceError("invalid", "invalid_json");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ServiceError("invalid", "invalid_request");
  }
  const keys = Object.keys(body);
  if (keys.some((key) => key !== "scope")) throw new ServiceError("invalid", "invalid_request");
  return ExportScopeSchema.parse((body as { scope?: unknown }).scope ?? {});
}
