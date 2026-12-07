const _KEY = /nvapi-[A-Za-z0-9_\-]+/g;
const _VENDOR_KEY =
  /\b(?:sk-(?=[A-Za-z0-9_\-]*\d)[A-Za-z0-9_\-]{20,}|sk_[A-Za-z0-9]{32,}|AQ\.[A-Za-z0-9_\-]{20,}|AIza[0-9A-Za-z_\-]{20,}|xai-[A-Za-z0-9_\-]{8,}|mc_live_[A-Za-z0-9_\-]{8,})/g;
const _BEARER =
  /\bbearer\s+(?=[A-Za-z0-9._~+/=\-]*\d|[A-Za-z0-9._~+/=\-]{20})[A-Za-z0-9._~+/=\-]{8,}/gi;
const _NAMED =
  /\b(api[_-]?key|apikey|access[_-]?token|auth[_-]?token|secret|password)=[^\s&"';,}\]]{8,}/gi;
const _QUERY_KEY = /(?<=[?&])(key|token)=[^\s&"';,}\]]{8,}/gi;
const _NAMED_JSON =
  /"(api[_-]?key|apikey|access[_-]?token|auth[_-]?token|secret|password)"\s*:\s*"[^"]+"/gi;

const MAX_SECRET_LITERALS = 256;
let _secretLiterals: string[] = [];

export function registerSecrets(secrets: Iterable<string>): void {
  _secretLiterals = [];
  addSecrets(secrets);
}

export function addSecrets(secrets: Iterable<string>): void {
  const merged = new Set(_secretLiterals);
  for (const s of secrets) {
    if (s.length >= 8) {
      if (merged.has(s)) merged.delete(s);
      merged.add(s);
    }
  }
  const list = [...merged];
  _secretLiterals = list.length > MAX_SECRET_LITERALS ? list.slice(list.length - MAX_SECRET_LITERALS) : list;
}

export function scrubKeys(text: string, mark = "[key]"): string {
  let out = text.replace(_KEY, mark);
  out = out.replace(_VENDOR_KEY, mark);
  out = out.replace(_BEARER, `Bearer ${mark}`);
  for (const s of _secretLiterals) {
    if (out.includes(s)) out = out.split(s).join(mark);
  }
  return out;
}

export function redact(text: unknown, limit = 300): string {
  let out = scrubKeys(String(text));
  out = out.replace(_NAMED, (m) => m.replace(/=[^]+$/, "=[key]"));
  out = out.replace(_QUERY_KEY, (m) => m.replace(/=[^]+$/, "=[key]"));
  out = out.replace(_NAMED_JSON, (m) => {
    const key = m.match(/"([^"]+)"/)?.[1] ?? "api_key";
    return `"${key}": "[key]"`;
  });
  return out.slice(0, limit);
}