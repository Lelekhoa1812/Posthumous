export type StoreScope = "preview" | "production";

export const PREVIEW_MONGO_DB = "posthumous_preview";
export const PRODUCTION_MONGO_DB = "posthumous";

/** ADR 0009 uses `test/` for preview-isolated objects; `preview/` is also allowed. */
export const PREVIEW_OBJECT_PREFIXES = ["test/", "preview/"] as const;

export function readStoreScope(env: Record<string, string | undefined> = process.env): StoreScope {
  const explicit = env.STORE_SCOPE?.trim();
  if (explicit === "preview" || explicit === "production") return explicit;
  // Off Vercel (local, CI, `vercel dev`) the database is the Neon test branch, so the stores must not be production's.
  // Operator scripts that must reach production stores set STORE_SCOPE=production explicitly.
  return env.VERCEL_ENV?.trim() === "production" ? "production" : "preview";
}

export function assertRuntimeStoreScope(env: Record<string, string | undefined> = process.env): void {
  const scope = readStoreScope(env);
  const vercel = env.VERCEL_ENV?.trim();
  if (vercel === "preview" && scope !== "preview") {
    throw new Error("STORE_SCOPE must be preview when VERCEL_ENV is preview");
  }
  if (vercel === "production" && scope !== "production") {
    throw new Error("STORE_SCOPE must be production when VERCEL_ENV is production");
  }
}

export function redisKeyNamespace(env: Record<string, string | undefined> = process.env): string {
  assertRuntimeStoreScope(env);
  return readStoreScope(env);
}

export function mongoDbName(env: Record<string, string | undefined> = process.env): string {
  assertRuntimeStoreScope(env);
  const scope = readStoreScope(env);
  const configured = env.MONGODB_DB?.trim();
  if (scope === "preview") {
    const name = configured ?? PREVIEW_MONGO_DB;
    if (name === PRODUCTION_MONGO_DB) {
      throw new Error("preview must not use the production Mongo database name");
    }
    return name;
  }
  const name = configured ?? PRODUCTION_MONGO_DB;
  if (name === PREVIEW_MONGO_DB) {
    throw new Error("production must not use the preview Mongo database name");
  }
  return name;
}

function isPreviewIsolatedKey(key: string): boolean {
  return PREVIEW_OBJECT_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function withStorageScopePrefix(key: string, env: Record<string, string | undefined> = process.env): string {
  if (readStoreScope(env) !== "preview") return key;
  if (isPreviewIsolatedKey(key)) return key;
  return `test/${key}`;
}

export function assertStorageWriteKey(key: string, env: Record<string, string | undefined> = process.env): void {
  assertRuntimeStoreScope(env);
  const scope = readStoreScope(env);
  const isolated = isPreviewIsolatedKey(key);
  if (scope === "preview" && !isolated) {
    throw new Error("preview storage writes must start with test/ or preview/");
  }
  if (scope === "production" && isolated) {
    throw new Error("production storage must not write test/ or preview/ keys");
  }
}