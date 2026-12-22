/**
 * Bench for reply speed: where one turn's time goes, from the question to her first line being saved.
 * Every database query and model call is timed. A moment counts as "database only" when a query is running and no model
 * call is: run from a laptop far from the database that time is mostly distance, so "near" (the total without it) is
 * closer to what a listener on the live site waits. Prints ids, step names and times only. Test branch; live NIM calls.
 *
 *   EVAL_COMPOSE=0 npx tsx src/bench/turn-timeline.ts [--ids mh-01,pnd-02] [--lines]
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { livePipelineAdapter } from "../eval/adapter-live";
import { loadDotEnv } from "../eval/env";
import type { EvalItem } from "../eval-schema";

const PACKAGE_ROOT = join(import.meta.dirname, "../..");

type Span = { kind: "db" | "model"; name: string; from: number; to: number };
const spans: Span[] = [];

function timeQueries(): void {
  const pg = createRequire(join(PACKAGE_ROOT, "../db/package.json"))("pg") as { Client: { prototype: { query: (...args: unknown[]) => unknown } } };
  const original = pg.Client.prototype.query;
  pg.Client.prototype.query = function timed(this: unknown, ...args: unknown[]) {
    const span: Span = { kind: "db", name: "query", from: performance.now(), to: Infinity };
    spans.push(span);
    const end = () => {
      span.to = performance.now();
    };
    // A pool passes a callback or gets a promise back; both are closed without touching the result.
    const last = args.length - 1;
    if (typeof args[last] === "function") {
      const callback = args[last] as (...inner: unknown[]) => unknown;
      args[last] = (...inner: unknown[]) => {
        end();
        return callback(...inner);
      };
      return original.apply(this, args);
    }
    const out = original.apply(this, args);
    if (out instanceof Promise) out.then(end, end);
    else end();
    return out;
  };
}

function timeModels(): void {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    let name = url.includes("mbed") ? "embed" : "call";
    if (typeof init?.body === "string" && name !== "embed") {
      const body = JSON.parse(init.body) as { model?: string; response_format?: { json_schema?: { name?: string } } };
      name = `${body.response_format?.json_schema?.name ?? "text"}:${(body.model ?? "?").split("/").pop()!.slice(0, 14)}`;
    }
    const span: Span = { kind: "model", name, from: performance.now(), to: Infinity };
    spans.push(span);
    const end = () => {
      span.to = Math.min(span.to, performance.now());
    };
    init?.signal?.addEventListener("abort", end, { once: true });
    try {
      const res = await original(input, init);
      // The body is read by the router right away, so the clone's end is the reply's end.
      void res.clone().arrayBuffer().then(end, end);
      return res;
    } catch (error) {
      end();
      throw error;
    }
  }) as typeof fetch;
}

/** Milliseconds between from and to in which some query ran and no model call did. */
function databaseOnly(own: Span[], from: number, to: number): number {
  const edges = [...new Set([from, to, ...own.flatMap((span) => [span.from, span.to])])].filter((at) => at >= from && at <= to).sort((a, b) => a - b);
  let total = 0;
  for (let index = 1; index < edges.length; index += 1) {
    const mid = (edges[index - 1]! + edges[index]!) / 2;
    const live = own.filter((span) => span.from <= mid && span.to >= mid);
    if (live.some((span) => span.kind === "db") && !live.some((span) => span.kind === "model")) total += edges[index]! - edges[index - 1]!;
  }
  return total;
}

const DEFAULT_IDS = "mh-01,mh-03,mh-07,pnd-02,pnd-05,pnd-12,xl-03,xl-16,ct-03,mt-02-t2,mt-06-t2,kin-01";

async function main(): Promise<void> {
  loadDotEnv();
  timeQueries();
  timeModels();
  const at = process.argv.indexOf("--ids");
  const want = (at >= 0 ? process.argv[at + 1]! : DEFAULT_IDS).split(",").map((id) => `hard-fict-vi-${id}`);
  const items = readFileSync(join(PACKAGE_ROOT, "fixtures/eval/hard.vi.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as EvalItem)
    .filter((item) => want.includes(item.id));
  const adapter = livePipelineAdapter({ mode: "product" });
  const ready = await adapter.prepare("fictional");
  const rows: Array<{ total: number; near: number }> = [];
  for (const item of items) {
    const viewer = ready.viewers[item.viewerAudience];
    if (!viewer) continue;
    spans.length = 0;
    const from = performance.now();
    const result = await adapter.ask(item, viewer);
    const to = performance.now();
    const own = spans.map((span) => ({ ...span, to: Math.min(span.to, to) }));
    const near = to - from - databaseOnly(own, from, to);
    rows.push({ total: to - from, near });
    const sec = (ms: number) => ((ms - from) / 1000).toFixed(1);
    console.log(`${item.id.slice(13)} ${result.envelope?.outcome ?? "-"} total ${((to - from) / 1000).toFixed(1)} near ${(near / 1000).toFixed(1)} queries ${own.filter((span) => span.kind === "db").length}`);
    if (process.argv.includes("--lines")) console.log(`   ${own.filter((span) => span.kind === "model").map((span) => `${span.name} ${sec(span.from)}-${sec(span.to)}`).join(" | ")}`);
  }
  const mid = (key: "total" | "near") => (rows.map((row) => row[key]).sort((a, b) => a - b)[Math.floor(rows.length / 2)]! / 1000).toFixed(1);
  if (rows.length > 0) console.log(`\n${rows.length} turns: total p50 ${mid("total")} s, near the database p50 ${mid("near")} s`);
  await adapter.cleanup?.();
  process.exit(0);
}

void main();
