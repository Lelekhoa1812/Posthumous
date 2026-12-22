/**
 * Bench for ADR 0016 phase 3 narrator answers: takes answered items from an eval trace, rebuilds each item's cited
 * quotes from the fictional fixtures, and calls the composer directly. Prints the narrator answer, the quote kept,
 * the rejection reasons and the latency. Live model calls (free tier); fixtures are fictional.
 *
 *   npx tsx src/bench/compose-replies.ts <trace.jsonl> [--limit 25] [--ids a,b] [--model qwen/qwen4-35b-a3b] [--roomy]
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStateStore, ROLE_PLANS, createRouter } from "@posthumous/router";
import { COMPOSE_DEFERRED, composeAnswer, personWordFor, type ComposeInput } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? (args[at + 1] ?? fallback) : fallback;
};
const tracePath = args[0];
if (!tracePath) throw new Error("usage: compose-replies.ts <trace.jsonl> [--limit N] [--ids a,b]");
const limit = Number(flag("limit", "25"));
const model = flag("model", "");
if (model) (ROLE_PLANS.answer_compose as unknown as { legs: unknown[] }).legs = [{ provider: "nim", chain: [model] }];
const ids = flag("ids", "").split(",").filter(Boolean);
const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "../../fixtures");
const SUBJECT = "Trần Mai Linh";

type TraceRow = { id: string; expected: string; actual: string; propositions: Array<{ kind: string; refs: Array<{ file?: string; charStart?: number; charEnd?: number }> }> };
type Item = { id: string; question: string; language?: string };

const items = new Map<string, Item>();
for (const name of ["eval/hard.vi.jsonl"]) {
  for (const line of readFileSync(join(fixtures, name), "utf8").split("\n")) {
    if (!line.trim()) continue;
    const item = JSON.parse(line) as Item;
    items.set(item.id, item);
  }
}
const fileCache = new Map<string, string>();
const fileText = (file: string) => {
  if (!fileCache.has(file)) fileCache.set(file, readFileSync(join(fixtures, file), "utf8"));
  return fileCache.get(file)!;
};

async function main(): Promise<void> {
  const rows = readFileSync(tracePath!, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as TraceRow)
    .filter((row) => (ids.length ? ids.includes(row.id) : row.actual === "ANSWER" || row.actual === "PARTIAL"))
    .filter((row) => row.propositions.length > 0 && row.propositions.length <= 4)
    .slice(0, limit);
  const router = createRouter({ store: new MemoryStateStore("bench-compose"), env: process.env as Record<string, string>, fetch });
  let passed = 0;
  const latencies: number[] = [];
  for (const row of rows) {
    const item = items.get(row.id);
    if (!item) continue;
    const quotes = row.propositions.flatMap((prop, index) => {
      const ref = prop.refs.find((r) => r.file && r.charStart != null && r.charEnd != null);
      if (!ref?.file) return [];
      const text = fileText(ref.file).slice(ref.charStart, ref.charEnd).replace(/\s+/g, " ").trim();
      const chat = /chat|whatsapp/i.test(ref.file);
      return [{ id: `p${index + 1}`, text, byPerson: prop.kind === "DIRECT" && !chat, teller: chat ? "family chat" : null, source: ref.file.split("/").pop() ?? null, around: fileText(ref.file).slice(Math.max(0, ref.charStart! - 200), ref.charEnd! + 200) }];
    });
    if (quotes.length === 0) continue;
    const input: ComposeInput = {
      question: item.question,
      earlierQuestion: null,
      // The VI suite's listeners are Vietnamese, including those who type without diacritics.
      locale: "vi",
      personWord: personWordFor(item.question, null, SUBJECT),
      knownNames: [SUBJECT, "Mai Linh"],
      gap: row.actual === "PARTIAL",
      quotes,
    };
    const start = Date.now();
    const out = await composeAnswer(router, input, args.includes("--roomy") ? { deadlineMs: 15_000, checkDeadlineMs: 15_000 } : COMPOSE_DEFERRED);
    const ms = Date.now() - start;
    latencies.push(ms);
    if (out.answer) passed += 1;
    const short = row.id.replace("hard-fict-vi-", "");
    console.log(`\n${short} ${row.actual} ${ms}ms ${out.provider ?? "-"}/${out.model ?? "-"} | ${item.question}`);
    for (const quote of quotes) console.log(`   ${quote.id}${quote.byPerson ? "" : " (told)"}: ${quote.text}`);
    if (out.answer) {
      for (const sentence of out.answer.sentences) console.log(`   => ${sentence.text}  [${sentence.cites.join(",")}]`);
      if (out.answer.unknown) console.log(`   => (gap) ${out.answer.unknown}`);
      console.log(`   quote: ${out.answer.quoteId ?? "none"}`);
    } else {
      console.log(`   REJECTED ${(out.rejected ?? []).join(",")}`);
      for (const sentence of out.draft?.sentences ?? []) console.log(`   x  ${sentence.text}  [${sentence.cites.join(",")}]`);
      if (out.draft?.unknown) console.log(`   x  (gap) ${out.draft.unknown}`);
    }
  }
  latencies.sort((a, b) => a - b);
  console.log(`\ncomposed ${passed}/${latencies.length}; p50 ${latencies[Math.floor(latencies.length / 2)] ?? 0} ms; max ${latencies.at(-1) ?? 0} ms`);
}

void main();
