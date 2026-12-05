import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { scrubKeys } from "@posthumous/router";
import { runConversationSuite } from "../conversation";
import { livePipelineAdapter } from "./adapter-live";
import { loadDotEnv } from "./env";
import { fakePipelineAdapter } from "./fake-adapter";
import { runEval, type RunMode } from "./run";
import { CLI_SUITES, isConversationSuite, SUITE_SETS, type CliSuiteName, type SuiteSet } from "./suite";

export type CliArgs = {
  suite: CliSuiteName;
  set: SuiteSet;
  mode: RunMode;
  out: string;
  limit?: number;
  ids?: string[];
  lang?: "en" | "vi";
};

const MODES = new Set<RunMode>(["cassette", "live", "product", "diagnostic"]);

export function parseArgs(argv: readonly string[]): CliArgs {
  let suite: CliArgs["suite"] | undefined;
  let set: SuiteSet = "base";
  let mode: CliArgs["mode"] | undefined;
  let out: string | undefined;
  let limit: number | undefined;
  let ids: string[] | undefined;
  let lang: CliArgs["lang"] | undefined;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--") continue;
    if (arg === "--suite" && next && (CLI_SUITES as readonly string[]).includes(next)) {
      suite = next as CliSuiteName;
      index += 1;
      continue;
    }
    if (arg === "--set" && next && (SUITE_SETS as readonly string[]).includes(next)) {
      set = next as SuiteSet;
      index += 1;
      continue;
    }
    if (arg === "--mode" && next && MODES.has(next as RunMode)) {
      mode = next as RunMode;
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
    if (arg === "--ids" && next && /^[\w,.-]+$/.test(next)) {
      ids = next.split(",").filter(Boolean);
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
  if (suite === "conversation") {
    const resolvedMode: RunMode = mode ?? "cassette";
    if (resolvedMode === "live" || resolvedMode === "product") {
      throw new Error("conversation suite runs offline only; omit --mode or use --mode cassette");
    }
    return {
      suite,
      set,
      mode: resolvedMode,
      out: out ?? `eval-results/${suite}-${resolvedMode}`,
      ...(limit != null ? { limit } : {}),
      ...(ids ? { ids } : {}),
      ...(lang ? { lang } : {}),
    };
  }
  if (!suite || !mode) {
    throw new Error("usage: pnpm eval --suite fictional|borman|conversation [--mode cassette|live|product|diagnostic] [--set base|pressure|all] [--out eval-results/] [--limit N] [--ids a,b,c] [--lang en|vi]");
  }
  const setSuffix = set === "base" ? "" : `-${set}`;
  return { suite, set, mode, out: out ?? `eval-results/${suite}-${mode}${setSuffix}`, ...(limit != null ? { limit } : {}), ...(ids ? { ids } : {}), ...(lang ? { lang } : {}) };
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  if (process.env.NODE_ENV === "production" && process.env.EVAL_ALLOW_FAKE === "1") {
    throw new Error("production rejects the fake pipeline adapter");
  }
  const args = parseArgs(argv);
  mkdirSync(args.out, { recursive: true });
  const log = (line: string) => {
    const safe = scrubKeys(line);
    appendFileSync(join(args.out, "progress.log"), `${safe}\n`);
    process.stderr.write(`${safe}\n`);
  };

  if (isConversationSuite(args.suite)) {
    // 100% offline deterministic cassette replay; zero live keys or database required.
    const diagnostic = args.mode === "diagnostic";
    const result = runConversationSuite({
      outDir: args.out,
      mode: diagnostic ? "diagnostic" : "cassette",
      gatesApply: !diagnostic,
      log,
      ...(args.limit != null ? { limit: args.limit } : {}),
      ...(args.ids ? { ids: args.ids } : {}),
      ...(args.lang ? { lang: args.lang } : {}),
    });
    return result.exitCode;
  }

  loadDotEnv();
  const mock = process.env.EVAL_ALLOW_FAKE === "1";
  const diagnostic = args.mode === "diagnostic";
  const adapter = mock ? fakePipelineAdapter("fail") : livePipelineAdapter({ mode: args.mode === "live" ? "product" : args.mode, log });
  const result = await runEval({
    suite: args.suite,
    set: args.set,
    mode: args.mode,
    outDir: args.out,
    adapter,
    mock,
    gatesApply: !diagnostic,
    log,
    ...(args.limit != null ? { limit: args.limit } : {}),
    ...(args.ids ? { ids: args.ids } : {}),
    ...(args.lang ? { lang: args.lang } : {}),
  });
  if (!mock && !diagnostic && result.report.gates.some((gate) => gate.required && gate.status !== "pass")) return 1;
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
