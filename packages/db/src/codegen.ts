import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { connectionString } from "./migrate";

const OUT = "src/types.ts";
const r = spawnSync(
  "kysely-codegen",
  ["--dialect", "postgres", "--out-file", OUT, "--exclude-pattern", "{neon_auth.*,public.schema_migrations}"],
  { stdio: "inherit", env: { ...process.env, DATABASE_URL: connectionString() } },
);
if (r.status !== 0) process.exit(r.status ?? 1);

// index.ts installs a pg parser that returns int8 as number; the generated select type must agree.
const src = readFileSync(OUT, "utf8");
const fixed = src.replace(
  "export type Int8 = ColumnType<string, bigint | number | string, bigint | number | string>;",
  "export type Int8 = ColumnType<number, bigint | number | string, bigint | number | string>;",
);
if (fixed === src) throw new Error("Int8 alias not found; update codegen.ts");
writeFileSync(OUT, fixed);
