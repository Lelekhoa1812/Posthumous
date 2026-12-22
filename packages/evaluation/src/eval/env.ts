/**
 * Load the repo env without printing values. The eval talks only to the Neon test branch.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export function loadDotEnv(): void {
  const path = join(PACKAGE_ROOT, "../../.env");
  if (existsSync(path)) readDotEnv(path);
  // Always, even with no .env file (a worktree, CI): keys can also come from the shell.
  dropProviders();
}

function readDotEnv(path: string): void {
  for (const rawLine of readFileSync(path, "utf8").split(/\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

/**
 * EVAL_DROP_PROVIDERS=gemini removes that provider's keys after .env loads. Unsetting them in the shell is not enough:
 * the loader above refills any key the shell left unset, so a "NIM-only" run silently planned with Gemini.
 *
 * Gemini is dropped by default (owner decision 2026-12-22): tests share the live site's free keys, 500 requests a day
 * each, and one evening of runs spent them. EVAL_DROP_PROVIDERS=none keeps every provider.
 */
function dropProviders(): void {
  const drop = (process.env.EVAL_DROP_PROVIDERS ?? "gemini").split(",").map((name) => name.trim().toLowerCase()).filter((name) => name && name !== "none");
  const prefixes: Record<string, string[]> = { gemini: ["GOOGLE_API_KEY", "GEMINI_API_KEY"], nim: ["NVIDIA_NIM_API_KEY"], openrouter: ["OPEN_ROUTER_API_KEY"] };
  for (const name of drop) {
    const keys = prefixes[name];
    if (!keys) throw new Error(`EVAL_DROP_PROVIDERS: unknown provider ${name}`);
    // Retrieval embeddings run on Gemini (the NIM embed models are gone), so dropping Gemini for chat must not drop it for vectors.
    if (name === "gemini") {
      const kept = Object.entries(process.env)
        .filter(([key, value]) => value && keys.some((prefix) => key === prefix || key.startsWith(`${prefix}_`)))
        .map(([, value]) => value as string);
      if (kept.length) process.env.EVAL_EMBED_GEMINI_KEYS = [...new Set(kept)].join(",");
    }
    for (const key of Object.keys(process.env)) {
      if (keys.some((prefix) => key === prefix || key.startsWith(`${prefix}_`))) delete process.env[key];
    }
  }
}

/** Point the app pool at the test branch. Never keep the owner URL. */
export function bindTestBranch(): void {
  const test = process.env.NEON_POSTGRES_URL_TEST;
  if (!test) throw new Error("NEON_POSTGRES_URL_TEST is required. The eval uses the Neon test branch.");
  if (process.env.NEON_POSTGRES_URL_DIRECT && process.env.NEON_POSTGRES_URL_DIRECT === test) {
    throw new Error("NEON_POSTGRES_URL_TEST must not be the direct owner URL");
  }
  delete process.env.NEON_POSTGRES_URL_DIRECT;
  process.env.NEON_POSTGRES_URL = test;
}
