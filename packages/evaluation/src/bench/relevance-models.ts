/**
 * Bench: which NIM model can stand in for the relevance judge when the first one stalls? Pairs come from the Vietnamese
 * pressure set: a question with its gold line (should be kept), and the same question with another gold line of the same
 * document (should be dropped; a few may answer by chance, so read the listed ones). Live NIM calls, fictional subject.
 *
 *   npx tsx src/bench/relevance-models.ts --model nvidia/nemotron-3.5-super-vl-120b-a12b [--limit 40]
 */
import { readFileSync } from "node:fs";
import { MemoryStateStore, ROLE_PLANS, createRouter } from "@posthumous/router";
import { checkRelevance, type EvidencePack, type VerifiedProposition } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const flag = (name: string, fallback: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1]! : fallback;
};
const model = flag("model", "");
const limit = Number(flag("limit", "40"));
if (model) (ROLE_PLANS.answer_relevance as unknown as { legs: unknown[] }).legs = [{ provider: "nim", chain: [model] }];

interface Ref { file: string; role: string; charStart: number; charEnd: number }
interface Row { id: string; question: string; outcome: string; references?: Ref[] }
const root = new URL("../../fixtures/", import.meta.url);
const rows = readFileSync(new URL("eval/hard.vi.jsonl", root), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Row);
const texts = new Map<string, string>();
function text(file: string): string | null {
  if (!texts.has(file)) {
    for (const base of ["", "fictional-subject/"]) {
      try {
        texts.set(file, readFileSync(new URL(base + file, root), "utf8"));
        break;
      } catch { /* try the next base */ }
    }
  }
  return texts.get(file) ?? null;
}
const support = (row: Row) => (row.references ?? []).filter((ref) => ref.role === "support" && text(ref.file));
// Follow-up turns need their earlier question, which this bench does not carry.
const single = rows.filter((row) => row.outcome === "ANSWER" && !row.id.includes("-mt-") && new Set(support(row).map((ref) => ref.file)).size === 1);
const every = Math.max(1, Math.floor(single.length / limit));
const pairs = single.filter((_, index) => index % every === 0).slice(0, limit).flatMap((row) => {
  const mine = support(row);
  const other = rows.flatMap(support).find((ref) => ref.file === mine[0]!.file && !(row.references ?? []).some((own) => own.file === ref.file && own.charStart < ref.charEnd && ref.charStart < own.charEnd));
  return [{ row, ref: mine[0]!, right: true }, ...(other ? [{ row, ref: other, right: false }] : [])];
});

async function main(): Promise<void> {
  const router = createRouter({ store: new MemoryStateStore("bench-relevance-models"), env: process.env as Record<string, string>, fetch });
  const took: number[] = [];
  let kept = 0, wrongKept = 0, silent = 0;
  const why: Record<string, number> = {};
  const queue = [...pairs];
  const notes: string[] = [];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let pair = queue.shift(); pair; pair = queue.shift()) {
      const { row, ref, right } = pair;
      const whole = text(ref.file)!;
      const quote = whole.slice(ref.charStart, ref.charEnd);
      const pack = { units: [{ unitId: "u1", segmentId: "s1", assetId: "a1", text: whole, authoredBySubject: true, sourceTitle: ref.file.split("/").at(-1), contextHeader: null }] } as unknown as EvidencePack;
      const propositions = [{ id: "p1", text: quote, kind: "DIRECT", claimIds: [], directQuote: true, evidence: [{ unitId: "u1", segmentId: "s1", assetId: "a1", version: 1, charStart: ref.charStart, charEnd: ref.charEnd, quote }] }] as VerifiedProposition[];
      const start = Date.now();
      const out = await checkRelevance(router, { question: row.question, context: "", propositions, pack, subjectName: "Trần Mai Linh" }, { deadlineMs: 8_000 });
      took.push(Date.now() - start);
      const verdict = out.verdicts?.get("p1") ?? null;
      if (!verdict) {
        silent += 1;
        const reason = `${out.failure ?? "missing-id"}/${(out.model ?? "-").split("/").at(-1)}`;
        why[reason] = (why[reason] ?? 0) + 1;
      }
      else if (right && verdict !== "unrelated") kept += 1;
      else if (!right && verdict === "answers") wrongKept += 1;
      if (verdict && (right ? verdict === "unrelated" : verdict === "answers")) notes.push(`  ${right ? "LOST " : "KEPT "} ${row.id.replace("hard-fict-vi-", "")} ${row.question} | ${quote.replace(/\s+/g, " ").slice(0, 110)}`);
    }
  }));
  took.sort((a, b) => a - b);
  const right = pairs.filter((pair) => pair.right).length;
  console.log(notes.sort().join("\n"));
  console.log(`${model || "live chain"}: gold kept ${kept}/${right}; other line kept ${wrongKept}/${pairs.length - right}; no verdict ${silent} ${JSON.stringify(why)}; p50 ${took[took.length >> 1]} ms, p90 ${took[Math.floor(took.length * 0.9)]} ms, max ${took.at(-1)} ms`);
}

void main();
