import { createHash } from "node:crypto";

export class NotJsonError extends Error {
  constructor(path: string, kind: string) {
    super(`value at ${path || "<root>"} is not plain JSON (${kind})`);
    this.name = "NotJsonError";
  }
}

/** Canonical JSON: sorted object keys, no whitespace. Refuses values JSON would silently coerce or drop. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalise(value, ""));
}

function normalise(v: unknown, path: string): unknown {
  if (v === null) return null;
  switch (typeof v) {
    case "string":
    case "boolean":
      return v;
    case "number":
      if (!Number.isFinite(v)) throw new NotJsonError(path, "non-finite number");
      return v;
    case "object": {
      if (Array.isArray(v)) return v.map((x, i) => normalise(x, `${path}[${i}]`));
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new NotJsonError(path, proto?.constructor?.name ?? "object");
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as object).sort()) out[k] = normalise((v as Record<string, unknown>)[k], `${path}.${k}`);
      return out;
    }
    default:
      throw new NotJsonError(path, typeof v);
  }
}

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export function hashJson(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}
