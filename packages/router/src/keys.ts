import { createHash } from "node:crypto";
import type { Provider } from "./catalog.js";

const KEY_SPLIT = /[,\s]+/;

export function keyFingerprint(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex").slice(0, 12);
}

export function loadProviderKeys(provider: Provider, env: Record<string, string>): string[] {
  const raw: string[] = [];
  for (const name of [provider.keyListVar, ...provider.keyAliases]) {
    const v = env[name] ?? "";
    if (v) raw.push(...v.split(KEY_SPLIT));
  }
  const prefixes: (string | null)[] = [provider.keyPrefix, ...provider.keyAliases];
  const multiKey = provider.keyPrefix !== null;
  for (const prefix of prefixes) {
    if (prefix && multiKey) {
      for (let i = 1; i <= 9; i++) {
        const v = env[`${prefix}_${i}`];
        if (v) raw.push(v);
      }
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of raw) {
    const t = k.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

export function keyHint(provider: Provider): string {
  if (provider.keyPrefix) {
    return `${provider.keyListVar} and ${provider.keyPrefix}_1..9`;
  }
  return provider.keyListVar;
}