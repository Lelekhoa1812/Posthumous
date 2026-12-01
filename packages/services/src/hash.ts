import { createHash } from "node:crypto";

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(v: unknown): unknown {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(sortValue);
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v as object).sort()) {
    out[k] = sortValue((v as Record<string, unknown>)[k]);
  }
  return out;
}

export function hashRequest(input: unknown): string {
  return createHash("sha256").update(canonicalJson(input)).digest("hex");
}