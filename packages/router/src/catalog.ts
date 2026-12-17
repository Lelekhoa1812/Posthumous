/**
 * Model and provider catalog, inherited from Prophet providers.py and checked against docs/research/provider-probe.md.
 * Third-party gateways (Matilda, FreeRouter) are excluded: subject content may only reach first-party providers (ADR 0006).
 */

export interface ModelInfo {
  id: string;
  provider: string;
  label: string;
}

export interface Provider {
  name: string;
  label: string;
  keyListVar: string;
  keyPrefix: string | null;
  keyAliases: readonly string[];
  baseUrl: string | null;
  baseUrlVar: string | null;
  defaultModels: readonly string[];
  probeModel: string | null;
  nimExtras: boolean;
  tokenParam: "max_tokens" | "max_completion_tokens";
  sendTemperature: boolean;
  schemaMode: "json_schema" | "prompt";
  silenceS: number | null;
  rpm: number | null;
  extraHeaders: Readonly<Record<string, string>>;
  sharedQuota: boolean;
}

const NIM_BASE_URL = "https://integrate.api.nvidia.com/v1";

export const NIM_DEFAULT_CHAIN = [
  "nvidia/nemotron-3-ultra-550b-a55b",
  "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
  "poolside/laguna-xs-2.1",
  "z-ai/glm-5.3-flash",
] as const;

export const CATALOG: readonly ModelInfo[] = [
  { id: "nvidia/nemotron-3-ultra-550b-a55b", provider: "nim", label: "Nemotron 3 Ultra 550B" },
  { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", provider: "nim", label: "Nemotron 3.5 Super VL 120B" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", provider: "nim", label: "Nemotron 3 Nano Omni 30B (reasoning)" },
  { id: "poolside/laguna-xs-2.1", provider: "nim", label: "Poolside Laguna XS 2.1" },
  { id: "z-ai/glm-5.3-flash", provider: "nim", label: "GLM 5.3 Flash" },
  { id: "qwen/qwen4-35b-a3b", provider: "nim", label: "Qwen4 35B A3B" },
  { id: "nvidia/nemotron-3.5-lightning-30b-a3b", provider: "nim", label: "Nemotron 3.5 Lightning 30B" },
  { id: "nvidia/nemotron-3.5-bolt-e4b", provider: "nim", label: "Nemotron 3.5 Bolt E4B" },
  { id: "claude-haiku-5-5", provider: "claude", label: "Claude Haiku 5.5" },
  { id: "claude-sonnet-5-5", provider: "claude", label: "Claude Sonnet 5.5" },
  { id: "claude-opus-5-5", provider: "claude", label: "Claude Opus 5.5" },
  { id: "claude-fable-5-2", provider: "claude", label: "Claude Fable 5.2" },
  { id: "gpt-6-luna", provider: "openai", label: "GPT-6 Luna" },
  { id: "gpt-6.1-terra", provider: "openai", label: "GPT-6.1 Terra" },
  { id: "gpt-6.2-sol", provider: "openai", label: "GPT-6.2 Sol" },
  { id: "gpt-6.2-astra", provider: "openai", label: "GPT-6.2 Astra" },
  { id: "gemini-3.5-flash", provider: "gemini", label: "Gemini 3.5 Flash" },
  { id: "gemini-3.6-flash", provider: "gemini", label: "Gemini 3.6 Flash" },
  { id: "gemini-3.7-flash", provider: "gemini", label: "Gemini 3.7 Flash" },
  { id: "gemini-3.8-flash", provider: "gemini", label: "Gemini 3.8 Flash" },
  { id: "gemini-3.1-flash-lite", provider: "gemini", label: "Gemini 3.1 Flash-Lite" },
  { id: "gemini-3.5-flash-lite", provider: "gemini", label: "Gemini 3.5 Flash-Lite" },
  { id: "grok-4.7", provider: "grok", label: "Grok 4.7" },
  { id: "grok-4.6", provider: "grok", label: "Grok 4.6" },
  { id: "grok-4.3", provider: "grok", label: "Grok 4.3" },
  { id: "nvidia/nemotron-3.5-super-vl:free", provider: "openrouter", label: "Nemotron 3.5 Super VL (free)" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", provider: "openrouter", label: "Nemotron 3 Ultra 550B (free)" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", provider: "openrouter", label: "Nemotron 3 Nano Omni 30B (free, reasoning)" },
  { id: "google/gemma-4-31b-it:free", provider: "openrouter", label: "Gemma 4 31B IT (free, experimental)" },
  { id: "google/gemma-4-26b-a4b-it:free", provider: "openrouter", label: "Gemma 4 26B A4B IT (free, experimental)" },
  { id: "recursive/flint-v1.0:free", provider: "openrouter", label: "Flint V1.0 (free, experimental)" },
];

export const MODELS: Record<string, ModelInfo> = Object.fromEntries(CATALOG.map((m) => [m.id, m]));

export function catalogIds(provider: string): string[] {
  return CATALOG.filter((m) => m.provider === provider).map((m) => m.id);
}

function prov(p: Omit<Provider, "defaultModels"> & { defaultModels?: readonly string[] }): Provider {
  return {
    ...p,
    defaultModels: p.defaultModels ?? catalogIds(p.name),
  };
}

export const PROVIDERS: Record<string, Provider> = {
  nim: prov({
    name: "nim",
    label: "NIM",
    keyListVar: "NVIDIA_NIM_API_KEYS",
    keyPrefix: "NVIDIA_NIM_API_KEY",
    keyAliases: [],
    baseUrl: NIM_BASE_URL,
    baseUrlVar: null,
    probeModel: "poolside/laguna-xs-2.1",
    nimExtras: true,
    tokenParam: "max_tokens",
    sendTemperature: true,
    schemaMode: "json_schema",
    silenceS: null,
    rpm: null,
    extraHeaders: {},
    sharedQuota: false,
  }),
  claude: prov({
    name: "claude",
    label: "Claude",
    keyListVar: "ANTHROPIC_API_KEY",
    keyPrefix: null,
    keyAliases: [],
    baseUrl: "https://api.anthropic.com/v1",
    baseUrlVar: null,
    probeModel: "claude-haiku-5-5",
    nimExtras: false,
    tokenParam: "max_tokens",
    sendTemperature: false,
    schemaMode: "prompt",
    silenceS: null,
    rpm: null,
    extraHeaders: {},
    sharedQuota: false,
  }),
  openai: prov({
    name: "openai",
    label: "ChatGPT",
    keyListVar: "OPENAI_API_KEY",
    keyPrefix: null,
    keyAliases: [],
    baseUrl: "https://api.openai.com/v1",
    baseUrlVar: null,
    probeModel: "gpt-6-luna",
    nimExtras: false,
    tokenParam: "max_completion_tokens",
    sendTemperature: false,
    schemaMode: "json_schema",
    silenceS: null,
    rpm: null,
    extraHeaders: {},
    sharedQuota: false,
  }),
  gemini: prov({
    name: "gemini",
    label: "Gemini",
    keyListVar: "GOOGLE_API_KEY",
    keyPrefix: "GOOGLE_API_KEY",
    keyAliases: ["GEMINI_API_KEY"],
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    baseUrlVar: null,
    probeModel: "gemini-3.5-flash-lite",
    nimExtras: false,
    tokenParam: "max_tokens",
    sendTemperature: true,
    schemaMode: "prompt",
    silenceS: 35,
    rpm: null,
    extraHeaders: {},
    sharedQuota: false,
  }),
  grok: prov({
    name: "grok",
    label: "Grok",
    keyListVar: "XAI_API_KEY",
    keyPrefix: null,
    keyAliases: [],
    baseUrl: "https://api.x.ai/v1",
    baseUrlVar: null,
    probeModel: "grok-4.3",
    nimExtras: false,
    tokenParam: "max_tokens",
    sendTemperature: true,
    schemaMode: "json_schema",
    silenceS: null,
    rpm: null,
    extraHeaders: {},
    sharedQuota: false,
  }),
  openrouter: prov({
    name: "openrouter",
    label: "OpenRouter",
    keyListVar: "OPEN_ROUTER_API_KEY",
    keyPrefix: "OPEN_ROUTER_API_KEY",
    keyAliases: [],
    baseUrl: "https://openrouter.ai/api/v1",
    baseUrlVar: null,
    probeModel: "nvidia/nemotron-3.5-super-vl:free",
    nimExtras: false,
    tokenParam: "max_tokens",
    sendTemperature: true,
    schemaMode: "prompt",
    silenceS: null,
    rpm: 20,
    extraHeaders: { "X-Title": "Posthumous" },
    sharedQuota: true,
  }),
};

export function getProvider(name: string): Provider {
  const p = PROVIDERS[name];
  if (!p) throw new Error(`unknown provider ${name}`);
  return p;
}

export function modelInfo(modelId: string): ModelInfo {
  const m = MODELS[modelId];
  if (!m) throw new Error(`unknown model ${modelId}`);
  return m;
}

export function resolveBaseUrl(provider: Provider, env: Record<string, string>): string | null {
  const override = provider.baseUrlVar ? env[provider.baseUrlVar]?.trim() : "";
  if (override) {
    return override.replace(/\/+$/, "");
  }
  return provider.baseUrl;
}

export function probeTarget(provider: Provider): string {
  if (provider.probeModel) return provider.probeModel;
  const chain = provider.defaultModels;
  return chain.at(-1) ?? "";
}