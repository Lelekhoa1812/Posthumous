import { mongoDbName as resolveMongoDbName } from "@posthumous/store-scope";

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required`);
  return v;
}

export function isMongoConfigured(): boolean {
  return Boolean(process.env.MONGODB_APP_URI || process.env.MONGODB_URI);
}

export function mongoAppUri(): string {
  const uri = process.env.MONGODB_APP_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_APP_URI is required");
  return uri;
}

export function mongoDbName(): string {
  return resolveMongoDbName();
}