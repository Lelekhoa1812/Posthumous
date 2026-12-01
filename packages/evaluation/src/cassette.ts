/**
 * Fetch wrapper for RouterDeps.fetch.
 * Record and replay are keyed by a hash of the URL path, the model, and the canonical body.
 * Keys are stripped before a cassette is written. A replay miss throws. It does not call the network.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scrubKeys, type RouterDeps } from "@posthumous/router";

type FetchFn = NonNullable<RouterDeps["fetch"]>;

export type CassetteMode = "record" | "replay";

const KEY_FIELDS = new Set([
  "authorization",
  "proxy_authorization",
  "api_key",
  "apikey",
  "api-key",
  "access_token",
  "auth_token",
  "secret",
  "password",
  "token",
  "bearer",
  "cookie",
  "set_cookie",
  "x_api_key",
]);

const DROP_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
]);

export class CassetteMissError extends Error {
  constructor(readonly cassetteKey: string) {
    super(`cassette replay miss: ${cassetteKey}`);
    this.name = "CassetteMissError";
  }
}

export type CassetteFetchOptions = {
  dir: string;
  mode: CassetteMode;
  fetch?: FetchFn;
};

type StoredCassette = {
  path: string;
  model: string;
  status: number;
  headers: Record<string, string>;
  body: string;
};

function fieldName(name: string): string {
  return name.toLowerCase().replace(/-/g, "_");
}

function isKeyField(name: string): boolean {
  return KEY_FIELDS.has(name.toLowerCase()) || KEY_FIELDS.has(fieldName(name));
}

/** Drop key fields, then scrub key-shaped strings. */
export function stripSecrets(value: unknown): unknown {
  if (typeof value === "string") return scrubKeys(value);
  if (Array.isArray(value)) return value.map((item) => stripSecrets(item));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (isKeyField(key)) continue;
      out[key] = stripSecrets(item);
    }
    return out;
  }
  return value;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stable(item)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function cassetteIdentity(url: string, bodyText: string): { path: string; model: string; hash: string } {
  let parsed: unknown = bodyText;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    parsed = bodyText;
  }
  let model = "";
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    const candidate = (parsed as Record<string, unknown>).model;
    if (typeof candidate === "string") model = candidate;
  }
  const path = urlPath(url);
  const canonical = stable(stripSecrets(parsed));
  const hash = createHash("sha256").update(`${path}\n${model}\n${canonical}`).digest("hex");
  return { path, model, hash };
}

function urlPath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    const cut = url.split("?")[0];
    return cut ?? url;
  }
}

function requestBody(input: RequestInfo | URL, init?: RequestInit): string {
  const body = init?.body;
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof Uint8Array) return new TextDecoder().decode(body);
  return "";
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function stripHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    if (DROP_HEADERS.has(key.toLowerCase())) return;
    out[key.toLowerCase()] = scrubKeys(value);
  });
  return out;
}

function stripBody(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    return scrubKeys(JSON.stringify(stripSecrets(parsed)));
  } catch {
    return scrubKeys(body);
  }
}

function readStored(file: string): StoredCassette {
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("cassette file is not an object");
  }
  const row = parsed as Record<string, unknown>;
  if (typeof row.body !== "string" || typeof row.status !== "number") {
    throw new Error("cassette file is missing a response");
  }
  const headers: Record<string, string> = {};
  if (row.headers !== null && typeof row.headers === "object" && !Array.isArray(row.headers)) {
    for (const [key, value] of Object.entries(row.headers as Record<string, unknown>)) {
      if (typeof value === "string" && !DROP_HEADERS.has(key.toLowerCase())) headers[key] = value;
    }
  }
  return { path: String(row.path ?? ""), model: String(row.model ?? ""), status: row.status, headers, body: row.body };
}

export function createCassetteFetch(options: CassetteFetchOptions): FetchFn {
  return async (input, init) => {
    const url = requestUrl(input);
    const identity = cassetteIdentity(url, requestBody(input, init));
    const file = join(options.dir, `${identity.hash}.json`);
    if (options.mode === "replay") {
      if (!existsSync(file)) throw new CassetteMissError(identity.hash);
      const stored = readStored(file);
      return new Response(stored.body, { status: stored.status, headers: stored.headers });
    }
    if (!options.fetch) throw new Error("cassette record mode needs a fetch implementation");
    const response = await options.fetch(input, init);
    const original = await response.text();
    const stored: StoredCassette = {
      path: identity.path,
      model: identity.model,
      status: response.status,
      headers: stripHeaders(response.headers),
      body: stripBody(original),
    };
    mkdirSync(options.dir, { recursive: true });
    writeFileSync(file, scrubKeys(JSON.stringify(stored, null, 2)));
    return new Response(original, { status: response.status, headers: response.headers });
  };
}
