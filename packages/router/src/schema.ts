import Ajv from "ajv";

export const STRIP_ALWAYS = new Set(["uniqueItems", "$schema", "$id", "title"]);
const NAME_MAPS = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);
const UNIMPL = /Unimplemented keys?:\s*(\[[^\]]*\])/i;

export function stripSchema(node: unknown, drop: Set<string> = STRIP_ALWAYS): unknown {
  if (node !== null && typeof node === "object" && !Array.isArray(node)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (drop.has(k)) continue;
      if (NAME_MAPS.has(k) && v !== null && typeof v === "object" && !Array.isArray(v)) {
        const sub: Record<string, unknown> = {};
        for (const [name, sch] of Object.entries(v as Record<string, unknown>)) {
          sub[name] = stripSchema(sch, drop);
        }
        out[k] = sub;
      } else {
        out[k] = stripSchema(v, drop);
      }
    }
    return out;
  }
  if (Array.isArray(node)) return node.map((i) => stripSchema(i, drop));
  return node;
}

export function unimplementedKeys(bodyText: string): Set<string> {
  const m = UNIMPL.exec((bodyText ?? "").replace(/\\"/g, '"'));
  if (!m) return new Set();
  try {
    const parsed = JSON.parse((m[1] ?? "[]").replace(/'/g, '"')) as unknown[];
    return new Set(parsed.map(String));
  } catch {
    return new Set();
  }
}

export function isFormatError(bodyText: string): boolean {
  const t = (bodyText ?? "").toLowerCase();
  return ["grammar", "response_format", "json_schema", "guided", "bad request"].some((s) => t.includes(s));
}

const ajv = new Ajv({ allErrors: false, strict: false });

export function validate(instance: unknown, schema: Record<string, unknown>): string | null {
  try {
    const validateFn = ajv.compile(schema);
    const ok = validateFn(instance);
    if (ok) return null;
    const err = validateFn.errors?.[0];
    if (!err) return "validation failed";
    const path = err.instancePath || "(root)";
    return `${path}: ${err.message ?? "invalid"}`.slice(0, 300);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return `invalid schema: ${msg}`.slice(0, 300);
  }
}

export function withSchemaHint(messages: { role: string; content: unknown }[], schema: Record<string, unknown>): { role: string; content: unknown }[] {
  const hint =
    "Reply with one JSON value that validates against this JSON Schema. No prose, no code fence.\n" +
    JSON.stringify(schema);
  const out = messages.map((m) => ({ ...m }));
  for (const m of out) {
    if (m.role === "system") {
      m.content = appendText(m.content, hint);
      return out;
    }
  }
  return [{ role: "system", content: hint }, ...out];
}

function appendText(content: unknown, text: string): unknown {
  if (Array.isArray(content)) {
    return [...content, { type: "text", text: "\n\n" + text }];
  }
  return `${content ?? ""}\n\n${text}`;
}

export function jsonSlice(text: string, schema?: Record<string, unknown> | null): string {
  try {
    JSON.parse(text);
    return text;
  } catch {
    /* not bare JSON */
  }
  let first: string | null = null;
  for (let start = 0; start < text.length; start++) {
    const ch = text[start];
    if (ch !== "{" && ch !== "[") continue;
    try {
      const end = findJsonEnd(text, start);
      if (end < 0) continue;
      const candidate = text.slice(start, end);
      if (!schema || validate(JSON.parse(candidate), schema) === null) {
        return candidate;
      }
      first ??= candidate;
    } catch {
      continue;
    }
  }
  return first ?? text;
}

function findJsonEnd(text: string, start: number): number {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      continue;
    }
    if (c === "{" || c === "[") depth++;
    if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}