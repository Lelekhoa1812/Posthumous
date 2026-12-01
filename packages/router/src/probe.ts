import { getProvider, probeTarget, resolveBaseUrl, PROVIDERS } from "./catalog.js";
import { loadProviderKeys, keyFingerprint } from "./keys.js";
import { registerSecrets } from "./redact.js";
import type { FetchFn } from "./types.js";

export async function checkKey(
  providerName: string,
  key: string,
  model: string | undefined,
  env: Record<string, string>,
  fetch: FetchFn = globalThis.fetch.bind(globalThis),
): Promise<{ status: number | null; error?: string }> {
  const provider = getProvider(providerName);
  registerSecrets([key]);
  const baseURL = resolveBaseUrl(provider, env);
  if (!baseURL) return { status: null, error: "no endpoint" };
  const target = model ?? probeTarget(provider);
  const maxTok = provider.nimExtras ? 4 : 16;
  const body = {
    model: target,
    messages: [{ role: "user", content: "ping" }],
    [provider.tokenParam]: maxTok,
    stream: true,
  };
  try {
    const res = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        accept: "text/event-stream",
        "content-type": "application/json",
        ...provider.extraHeaders,
      },
      body: JSON.stringify(body),
    });
    return { status: res.status };
  } catch (e) {
    return { status: null, error: e instanceof Error ? e.name : "error" };
  }
}

export function listConfiguredProviders(env: Record<string, string>): string[] {
  return Object.keys(PROVIDERS).filter((name) => loadProviderKeys(getProvider(name), env).length > 0);
}

export { keyFingerprint };