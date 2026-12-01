export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required`);
  return v;
}

export function mongoAppUri(): string {
  return requireEnv("MONGODB_APP_URI");
}

export function mongoDbName(): string {
  return process.env.MONGODB_DB ?? "posthumous";
}