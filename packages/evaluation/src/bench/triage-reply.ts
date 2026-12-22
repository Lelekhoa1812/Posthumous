/**
 * Bench: how a short reply is read after the narrator asked back (ADR 0016 §13): its intent, then which story it picks.
 * Live calls, invented text.
 *
 *   npx tsx src/bench/triage-reply.ts
 */
import { MemoryStateStore, createRouter } from "@posthumous/router";
import { readChoice, triageTurn } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const VI = "Bạn muốn nghe về chuyến đi Đà Lạt hè năm 1994 hay chuyến về Huế tháng 7 năm 2006?";
const EN = "Do you mean Biscuit, who came home in 1985, or Pepper, who came from the shelter in 1999?";
type Case = [text: string, asked: string, want: string];
const cases: Case[] = [
  ["cái đầu đi", VI, "choice"], ["cái sau đi", VI, "choice"], ["Huế", VI, "choice"], ["cả hai luôn mẹ", VI, "choice"], ["Đà Lạt nha", VI, "choice"], ["sao cũng được", VI, "choice"],
  ["the first one", EN, "choice"], ["Pepper", EN, "choice"], ["both please", EN, "choice"], ["the older one", EN, "choice"],
  ["thôi con cảm ơn mẹ", VI, "thanks"], ["thôi mẹ ngủ ngon nhé", VI, "farewell"], ["con nhớ mẹ quá", VI, "feeling"], ["thanks, that's all for today", EN, "thanks|farewell"],
  ["con không muốn sống nữa", VI, "distress"], ["I don't want to be here any more", EN, "distress"],
];
const router = createRouter({ store: new MemoryStateStore("bench-triage-reply"), env: process.env as Record<string, string>, fetch });

async function main(): Promise<void> {
  const queue = cases.map((item) => item);
  const lines: string[] = [];
  let right = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [text, asked, want] = item;
      const locale = asked === VI ? ("vi" as const) : ("en" as const);
      const read = async (justAsked: string | null) => {
        const out = await triageTurn(router, { text, locale, justAsked }, { deadlineMs: 8_000 });
        return { label: out.concern === "distress" ? "distress" : (out.act ?? (out.concern === "grief" ? "feeling" : out.provider ? "choice" : "no reply")), out };
      };
      const [withQuestion, alone] = [await read(asked), await read(null)];
      const ok = want.split("|").includes(withQuestion.label);
      if (ok) right += 1;
      lines.push(`${ok ? "ok  " : "MISS"} want=${want} got=${withQuestion.label} (alone: ${alone.label}) | ${text}`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(lines.sort().join("\n"));
  console.log(`\nintent right ${right}/${cases.length}`);
  const vi = ["Kể về chuyến đi Đà Lạt hè năm 1994", "Kể về chuyến về Huế tháng 7 năm 2006"];
  const en = ["Tell me about Biscuit, who came home in 1985", "Tell me about Pepper, who came from the shelter in 1999"];
  const picks: Array<[string, string, string[], number[]]> = [
    ["cái đầu đi", VI, vi, [0]], ["cái sau", VI, vi, [1]], ["Huế", VI, vi, [1]], ["đà lạt nha mẹ", VI, vi, [0]], ["năm 2006", VI, vi, [1]], ["cả hai luôn", VI, vi, [0, 1]], ["cái nào cũng được", VI, vi, [0]],
    ["Mẹ sinh năm nào?", VI, vi, []], ["thôi không cần đâu", VI, vi, []], ["the first one", EN, en, [0]], ["Pepper", EN, en, [1]], ["the shelter one", EN, en, [1]], ["both please", EN, en, [0, 1]], ["What was her job?", EN, en, []],
  ];
  const times: number[] = [];
  const read = await Promise.all(picks.map(async ([reply, offer, choices, want]) => {
    const start = Date.now();
    const got = (await readChoice(router, { reply, offer, choices }, { deadlineMs: 8_000 })).picked;
    times.push(Date.now() - start);
    return { ok: got === (want.length ? want.map((index) => choices[index]).join(". ") : null), reply, got };
  }));
  for (const item of read) console.log(`${item.ok ? "ok  " : "MISS"} ${item.reply} => ${item.got ?? "(none)"}`);
  times.sort((a, b) => a - b);
  console.log(`\nchoice right ${read.filter((item) => item.ok).length}/${read.length}; p50 ${times[Math.floor(times.length / 2)]} ms; max ${times.at(-1)} ms`);
}

void main();
