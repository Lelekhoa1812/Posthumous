#!/usr/bin/env node
// Runs `next dev` against the Neon test branch, so UI audits never write to production data.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const env = { ...process.env };
for (const raw of readFileSync(new URL("../../.env", import.meta.url), "utf8").split("\n")) {
  const line = raw.trim();
  if (!line || line.startsWith("#")) continue;
  const i = line.indexOf("=");
  if (i < 1) continue;
  let v = line.slice(i + 1);
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, i)] = v;
}
if (!env.NEON_POSTGRES_URL_TEST || env.NEON_POSTGRES_URL_TEST === env.NEON_POSTGRES_URL) {
  console.error("refusing: NEON_POSTGRES_URL_TEST is missing or equals production");
  process.exit(1);
}
env.NEON_POSTGRES_URL = env.NEON_POSTGRES_URL_TEST;
delete env.NEON_POSTGRES_URL_DIRECT;
env.VERCEL_ENV = "development";

const port = process.argv[2] ?? "3000";
const child = spawn("pnpm", ["--filter", "web", "exec", "next", "dev", "--port", port], { env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
