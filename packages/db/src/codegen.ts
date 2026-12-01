import { spawnSync } from "node:child_process";
import { connectionString } from "./migrate";

const r = spawnSync(
  "kysely-codegen",
  ["--dialect", "postgres", "--out-file", "src/types.ts", "--exclude-pattern", "{neon_auth.*,public.schema_migrations}"],
  { stdio: "inherit", env: { ...process.env, DATABASE_URL: connectionString() } },
);
process.exit(r.status ?? 1);
