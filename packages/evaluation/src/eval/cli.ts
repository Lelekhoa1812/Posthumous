import { pathToFileURL } from "node:url";
import type { SuiteName } from "./adapter";
import { livePipelineAdapter } from "./adapter-live";
import { fakePipelineAdapter } from "./fake-adapter";
import { runEval } from "./run";

export type CliArgs = {
  suite: SuiteName;
  mode: "cassette" | "live";
  out: string;
  limit?: number;
  lang?: "en" | "vi";
};

export function parseArgs(argv: readonly string[]): CliArgs {
  let suite: CliArgs["suite"] | undefined;
  let mode: CliArgs["mode"] | undefined;
  let out: string | undefined;
  let limit: number | undefined;
  let lang: CliArgs["lang"] | undefined;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--suite" && (next === "fictional" || next === "borman")) {
      suite = next;
      index += 1;
      continue;
    }
    if (arg === "--mode" && (next === "cassette" || next === "live")) {
      mode = next;
      index += 1;
      continue;
    }
    if (arg === "--out" && next) {
      out = next;
      index += 1;
      continue;
    }
    if (arg === "--limit" && next && /^\d+$/.test(next)) {
      limit = Number(next);
      index += 1;
      continue;
    }
    if (arg === "--lang" && (next === "en" || next === "vi")) {
      lang = next;
      index += 1;
      continue;
    }
    throw new Error(`unknown argument: ${arg ?? ""}`);
  }
  if (!suite || !mode || !out) {
    throw new Error("usage: pnpm eval --suite fictional|borman --mode cassette|live --out eval-results/ [--limit N] [--lang en|vi]");
  }
  return { suite, mode, out, ...(limit != null ? { limit } : {}), ...(lang ? { lang } : {}) };
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  if (process.env.NODE_ENV === "production" && process.env.EVAL_ALLOW_FAKE === "1") {
    throw new Error("production rejects the fake pipeline adapter");
  }
  const args = parseArgs(argv);
  const mock = process.env.EVAL_ALLOW_FAKE === "1";
  const adapter = mock ? fakePipelineAdapter("fail") : livePipelineAdapter();
  const result = await runEval({
    suite: args.suite,
    mode: args.mode,
    outDir: args.out,
    adapter,
    mock,
    ...(args.limit != null ? { limit: args.limit } : {}),
    ...(args.lang ? { lang: args.lang } : {}),
  });
  return result.exitCode;
}

function isEntry(): boolean {
  const script = process.argv[1];
  if (!script) return false;
  return import.meta.url === pathToFileURL(script).href;
}

if (isEntry()) {
  main()
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "eval failed";
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
