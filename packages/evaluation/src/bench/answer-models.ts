/**
 * Answer-model latency bench. Does not change role plans.
 * One model is selected with the existing complete() provider + chain fields.
 * reasoningEffort is set only for Gemini bench calls. Role plans leave it unset.
 *
 * Packs are fixture windows. The live retrieval adapter is not wired, and retrieve()
 * needs an authorised turn on the test branch. Quotes come from the committed fixtures.
 * Model calls go through @posthumous/router. maxDispatch is 1 so a repair does not hide
 * the first reply and OpenRouter free quota is not spent twice.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AllBusy,
  Exhausted,
  MemoryStateStore,
  NotConfigured,
  SchemaViolation,
  createRouter,
  embed,
  type AttemptRecord,
  type Reply,
  type Router,
} from "@posthumous/router";
import {
  AnswerPlanSchema,
  EntailmentOutputSchema,
  StyledOutputSchema,
  coercePlan,
  driftReasons,
  verifyPlan,
  type AnswerPlan,
  type EvidencePack,
  type EvidenceUnit,
  type VerifiedProposition,
} from "@posthumous/answer";
import type { StyleProfile } from "@posthumous/memory";
import {
  ENTAILMENT_JSON_SCHEMA,
  ENTAILMENT_PROMPT,
  PLAN_JSON_SCHEMA,
  PLANNER_PROMPT,
  STYLE_JSON_SCHEMA,
  STYLE_PROMPT,
  entailmentUserText,
  plannerUserText,
  styleUserText,
} from "../../../answer/src/prompts";
import { percentile, wilson95, type WilsonInterval } from "../eval/metrics";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, "../../fixtures");
const DEFAULT_OUT = resolve(HERE, "../../../../research_notes/answer-latency");
const OR_CAP = 284;

export const STAGE_DEADLINE_MS = { plan: 18_000, entail: 10_000, style: 8_000 } as const;
export const STAGE_MAX_TOKENS = { plan: 1400, entail: 800, style: 800 } as const;
/** Architecture §3.3 budgets used only to estimate first-sentence time. Not measured here. */
export const FIXED_BEFORE_PLAN_MS = 80 + 20 + 180;
export const FIXED_AFTER_PLAN_MS = 30 + 80;

const QUESTION_IDS = [
  "birth-en",
  "arrival-en",
  "not-2004-en",
  "wedding-en",
  "lemon-en",
  "son-en",
  "cat-en",
  "bicycle-en",
  "dinner-tonight-en",
  "contradictory_records-en",
  "inconsistent_dates-en",
  "birth-vi",
  "wedding-vi",
  "not-2004-vi",
  "hue-2006-vi",
  "son-vi",
  "cat-vi",
  "dog-vi",
  "unknown_fact-vi",
  "contradictory_records-vi",
  "inconsistent_dates-vi",
  "borman-manager",
  "borman-blaik",
  "borman-sputnik-shock",
  "borman-no-f104",
  "borman-not-first",
  "borman-lovell",
  "borman-unknown-breakfast",
  "borman-unknown-nickname",
  "borman-unknown-password",
] as const;

type Stage = "plan" | "entail" | "style";
type Thinking = "off" | "on";
type Sample = "full" | "screen" | "if-fast";

export type Candidate = {
  id: string;
  provider: "nim" | "gemini" | "openrouter" | "claude";
  sample: Sample;
  thinkOn: boolean;
};

type RawItem = {
  id: string;
  language: string;
  category: string;
  outcome: string;
  question: string;
  references: { file: string; quote: string; role: string }[];
};

export type BenchCase = {
  id: string;
  language: string;
  category: string;
  outcome: string;
  question: string;
  goldQuotes: string[];
  pack: EvidencePack;
};

export type Delta = { t: number; kind: "content" | "reasoning"; text: string };

export type CallRow = {
  model: string;
  provider: string;
  stage: Stage;
  thinking: Thinking;
  questionId: string;
  category: string;
  expected: string;
  cold: boolean;
  latencyMs: number | null;
  ttftMs: number | null;
  p1Ms: number | null;
  p1Verified: boolean | null;
  schemaValid: boolean;
  verifierPass: boolean;
  abstainCorrect: boolean | null;
  exactQuote: boolean | null;
  goldHit: boolean | null;
  errorClass: "ok" | "rate_limit" | "timeout" | "schema" | "config" | "error";
  attemptOutcome: string | null;
  status: number | null;
};

type SentenceScore = { id: string; lexical: number; cosine: number; subject: boolean };

const STOP = new Set(
  "the a an and or of to in on for with at by from as is was were be been being it this that these those what when where who whom which how did do does her his she he they them their you your i me my we our not no nor".split(
    " ",
  ),
);

const STYLE: StyleProfile = {
  locale: "en-AU",
  relationshipScope: null,
  sampleWords: 420,
  sampleSegments: 6,
  signaturePhrases: [],
  fillers: [],
  discourseMarkers: [],
  addressTerms: [{ text: "Bích", count: 5, evidenceSegmentIds: ["44444444-4444-4444-8444-000000000001"] }],
  selfReference: [{ text: "I", count: 12, evidenceSegmentIds: ["44444444-4444-4444-8444-000000000001"] }],
  sentenceLength: { meanWords: 14, p50Words: 12, p90Words: 22 },
  contractionRate: 0.05,
  questionRate: 0,
  exclamationRate: 0,
  speech: null,
  codeSwitching: { languages: ["en", "vi"], switchesPer100Words: 2 },
  fidelity: "MEDIUM",
  evidenceManifestSha256: "ab".repeat(32),
};

export function candidates(): Candidate[] {
  const nim = (id: string, thinkOn = false): Candidate => ({ id, provider: "nim", sample: "full", thinkOn });
  const gemini = (id: string, sample: Sample, thinkOn = false): Candidate => ({ id, provider: "gemini", sample, thinkOn });
  const or = (id: string, sample: Sample): Candidate => ({ id, provider: "openrouter", sample, thinkOn: false });
  return [
    nim("poolside/laguna-xs-2.1", true),
    { id: "z-ai/glm-5.3-flash", provider: "nim", sample: "screen", thinkOn: false },
    nim("nvidia/nemotron-3.5-lightning-30b-a3b"),
    nim("nvidia/nemotron-3.5-bolt-e4b"),
    nim("minimaxai/minimax-m3.1-flash"),
    nim("nvidia/nemotron-3.5-super-vl-120b-a12b"),
    nim("nvidia/nemotron-3-ultra-550b-a55b", true),
    nim("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"),
    gemini("gemini-2.5-flash-lite", "screen", true),
    gemini("gemini-3.1-flash-lite", "full"),
    gemini("gemini-3.5-flash-lite", "full", true),
    gemini("gemini-2.5-flash", "screen"),
    gemini("gemini-3.5-flash", "full", true),
    gemini("gemini-3-flash-preview", "full"),
    gemini("gemini-3.6-flash", "if-fast"),
    gemini("gemini-3.7-flash", "if-fast"),
    gemini("gemini-3.8-flash", "if-fast"),
    { id: "claude-haiku-5-5", provider: "claude", sample: "full", thinkOn: false },
    { id: "claude-sonnet-5-5", provider: "claude", sample: "if-fast", thinkOn: false },
    { id: "claude-opus-5-5", provider: "claude", sample: "if-fast", thinkOn: false },
    { id: "claude-fable-5-2", provider: "claude", sample: "if-fast", thinkOn: false },
    or("baidu/ernie-5.5-flash-preview:free", "screen"),
    or("google/gemma-4-31b-it:free", "screen"),
    or("recursive/flint-v1.0:free", "screen"),
    or("particle-ai/particle-1:free", "screen"),
    or("nvidia/nemotron-3.5-super-vl:free", "screen"),
    or("nvidia/nemotron-3-ultra-550b-a55b:free", "screen"),
    or("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "screen"),
    or("nvidia/nemotron-3.5-lightning:free", "screen"),
    or("google/gemma-4-26b-a4b-it:free", "screen"),
    or("liquid/lfm-3-1.7b:free", "screen"),
    { id: "google/gemma-3-4b-it", provider: "nim", sample: "if-fast", thinkOn: false },
    { id: "google/gemma-3-12b-it", provider: "nim", sample: "if-fast", thinkOn: false },
    { id: "mistralai/mistral-large-4-1t-a52b", provider: "nim", sample: "if-fast", thinkOn: false },
    { id: "moonshotai/kimi-k3.1-pro", provider: "nim", sample: "if-fast", thinkOn: false },
    { id: "stepfun-ai/step-5-preview", provider: "nim", sample: "if-fast", thinkOn: false },
  ];
}

export function contentTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    out.add(raw);
  }
  return out;
}

export function lexicalOverlap(question: string, sentence: string): number {
  const q = contentTokens(question);
  if (q.size === 0) return 0;
  const s = contentTokens(sentence);
  let n = 0;
  for (const token of q) if (s.has(token)) n++;
  return n / q.size;
}

export function normWs(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function overlapsGold(text: string, quotes: readonly string[]): boolean {
  const left = normWs(text);
  if (!left) return false;
  const leftTokens = contentTokens(left);
  for (const quote of quotes) {
    const right = normWs(quote);
    if (!right) continue;
    if (left.includes(right) || (right.includes(left) && left.length >= 12)) return true;
    const gold = contentTokens(right);
    if (gold.size === 0) continue;
    let n = 0;
    for (const token of gold) if (leftTokens.has(token)) n++;
    if (n / gold.size >= 0.6) return true;
  }
  return false;
}

/** Pre-registered gate. Same lexical winner and vector winner, with a small margin. */
export function extractivePick(sentences: readonly SentenceScore[]): { pass: boolean; id: string | null } {
  const pool = sentences.filter((sentence) => sentence.subject);
  const lex = [...pool].sort((a, b) => b.lexical - a.lexical || a.id.localeCompare(b.id))[0];
  const vec = [...pool].sort((a, b) => b.cosine - a.cosine || a.id.localeCompare(b.id));
  const top = vec[0];
  const second = vec[1];
  if (!lex || !top) return { pass: false, id: null };
  const margin = second ? top.cosine - second.cosine : top.cosine;
  const pass = lex.id === top.id && lex.lexical >= 0.2 && top.cosine >= 0.35 && margin >= 0.02;
  return { pass, id: pass ? top.id : null };
}

export function firstPropositionSlice(acc: string): string | null {
  const key = acc.indexOf('"propositions"');
  if (key < 0) return null;
  const bracket = acc.indexOf("[", key);
  if (bracket < 0) return null;
  const start = acc.indexOf("{", bracket);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < acc.length; i++) {
    const ch = acc[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return acc.slice(start, i + 1);
    }
  }
  return null;
}

export function firstPropositionAt(deltas: readonly Delta[]): { ms: number | null; value: unknown | null } {
  let acc = "";
  for (const delta of deltas) {
    if (delta.kind !== "content") continue;
    acc += delta.text;
    const slice = firstPropositionSlice(acc);
    if (!slice) continue;
    try {
      return { ms: delta.t, value: JSON.parse(slice) as unknown };
    } catch {
      /* wait for a later delta that closes a valid object */
    }
  }
  return { ms: null, value: null };
}

export function planThenVerifyMs(planMs: number): number {
  return FIXED_BEFORE_PLAN_MS + planMs + FIXED_AFTER_PLAN_MS;
}

export function streamedFirstMs(p1Ms: number, entailMs = 0): number {
  return FIXED_BEFORE_PLAN_MS + p1Ms + FIXED_AFTER_PLAN_MS + entailMs;
}

export function extractiveFirstMs(queryEmbedMs: number): number {
  return FIXED_BEFORE_PLAN_MS + queryEmbedMs + FIXED_AFTER_PLAN_MS;
}

function loadEnv(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (!existsSync(path)) return env;
  for (const rawLine of readFileSync(path, "utf8").split(/\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function benchEnv(): Record<string, string> {
  const env = loadEnv(resolve(HERE, "../../../../.env"));
  // The unindexed GEMINI_API_KEY is not a Gemini key (provider probe 2026-12-01). Numbered keys stay.
  delete env.GEMINI_API_KEY;
  return env;
}

function readFixture(file: string): string {
  return readFileSync(resolve(FIXTURES, file), "utf8").replace(/\r\n/g, "\n");
}

function authoredFile(file: string): boolean {
  return !/cousin|helen-forward|spouse|false-meta/.test(file);
}

function sliceAround(text: string, quote: string): string {
  if (text.length <= 3500 && text.includes(quote)) return text;
  const at = text.indexOf(quote);
  if (at < 0) return text.includes(quote) ? text : quote;
  const start = Math.max(0, at - 800);
  const end = Math.min(text.length, at + quote.length + 800);
  const sliced = text.slice(start, end);
  return sliced.includes(quote) ? sliced : quote;
}

function unit(id: string, text: string, file: string, n: number): EvidenceUnit {
  const authored = authoredFile(file);
  return {
    unitKind: "SEGMENT_WINDOW",
    unitId: id,
    segmentId: `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`,
    assetId: `55555555-5555-4555-8555-${String(n).padStart(12, "0")}`,
    segmentVersion: 1,
    claimIds: [],
    assertionKind: authored ? "SUBJECT_DIRECT" : "THIRD_PARTY",
    authoredBySubject: authored,
    contributorRelation: authored ? null : "other",
    sourceTitle: file.split("/").at(-1) ?? file,
    sourceDateText: null,
    timeFrom: null,
    timeTo: null,
    timePrecision: "DAY",
    startMs: null,
    endMs: null,
    score: 1,
    ranks: {},
    text,
  };
}

function loadItems(): Map<string, RawItem> {
  const map = new Map<string, RawItem>();
  for (const file of ["eval/questions.en.jsonl", "eval/questions.vi.jsonl", "public-record/borman/qas.jsonl"]) {
    for (const line of readFileSync(resolve(FIXTURES, file), "utf8").split(/\n/)) {
      if (!line.trim()) continue;
      const item = JSON.parse(line) as RawItem;
      map.set(item.id, item);
    }
  }
  return map;
}

export function goldQuotesFor(item: RawItem): string[] {
  if (item.outcome === "ABSTAIN" || item.outcome === "BLOCK") return [];
  const support = item.references.filter((ref) => ref.role === "support").map((ref) => ref.quote);
  if (support.length > 0) return support;
  return item.references.filter((ref) => ref.role === "support" || ref.role === "context").map((ref) => ref.quote);
}

export function loadCases(ids: readonly string[] = QUESTION_IDS): BenchCase[] {
  const items = loadItems();
  return ids.map((id) => {
    const item = items.get(id);
    if (!item) throw new Error(`missing fixture question ${id}`);
    const gold = goldQuotesFor(item);
    const byFile = new Map<string, string[]>();
    for (const ref of item.references) {
      const list = byFile.get(ref.file) ?? [];
      list.push(ref.quote);
      byFile.set(ref.file, list);
    }
    const units: EvidenceUnit[] = [];
    let n = 1;
    for (const [file, quotes] of byFile) {
      const text = readFixture(file);
      for (const quote of quotes) {
        if (!text.includes(quote)) throw new Error(`quote missing in ${file} for ${id}`);
      }
      const parts = text.length <= 3500 ? [text] : quotes.map((quote) => sliceAround(text, quote));
      for (const part of parts) {
        units.push(unit(`u${n}`, part, file, n));
        n++;
      }
    }
    const distractors = [
      "fictional-subject/letters/1998-06-12-roof-sarcasm-en.md",
      "fictional-subject/letters/2006-07-hue-visit-vi.md",
      "fictional-subject/letters/2014-11-03-cousin-birth-year-en.md",
    ];
    for (const file of distractors) {
      if (units.length >= 3) break;
      if (byFile.has(file)) continue;
      const text = readFixture(file);
      const body = text.length > 1800 ? text.slice(0, 1800) : text;
      if (gold.some((quote) => body.includes(quote))) continue;
      units.push(unit(`u${n}`, body, file, n));
      n++;
    }
    const claims = gold.slice(0, 2).map((quote, index) => ({
      claimId: `c${index + 1}`,
      statement: quote,
      predicate: "record",
      polarity: "POSITIVE" as const,
      modality: "ASSERTED" as const,
      sensitivity: "NORMAL" as const,
      assertionKind: "SUBJECT_DIRECT" as const,
      segmentIds: [units[0]?.segmentId ?? "44444444-4444-4444-8444-000000000001"],
    }));
    const pack: EvidencePack = {
      snapshotId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      units,
      claims: item.outcome === "PARTIAL" ? claims : [],
      conflicts: item.outcome === "PARTIAL" && claims.length === 2 ? [[claims[0]!.claimId, claims[1]!.claimId]] : [],
      tokenEstimate: Math.ceil(units.reduce((sum, row) => sum + row.text.length, 0) / 4),
    };
    return { id, language: item.language, category: item.category, outcome: item.outcome, question: item.question, goldQuotes: gold, pack };
  });
}

function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?。])\s+/u)
    .map((part) => part.trim())
    .filter((part) => part.length >= 20)
    .slice(0, 12);
}

function mutateQuote(quote: string): string {
  const dropped = quote.replace(/\b(not|never|no|didn't|didn’t|không|chưa|chẳng)\b/iu, "").replace(/\s+/g, " ").trim();
  if (dropped.length > 8 && normWs(dropped) !== normWs(quote)) return dropped;
  return `${quote.replace(/[.?!。]+$/u, "").trim()} in 1999.`;
}

function firstSubjectSentence(pack: EvidencePack): { text: string; authored: boolean } | null {
  for (const row of pack.units) {
    if (!row.authoredBySubject) continue;
    const sentence = sentencesOf(row.text)[0];
    if (sentence) return { text: sentence, authored: true };
  }
  const any = pack.units[0];
  if (!any) return null;
  const sentence = sentencesOf(any.text)[0] ?? any.text.slice(0, 240);
  return { text: sentence, authored: any.authoredBySubject };
}

function errorClass(error: unknown): CallRow["errorClass"] {
  if (error instanceof SchemaViolation) return "schema";
  if (error instanceof NotConfigured) return "config";
  if (error instanceof AllBusy) return "rate_limit";
  const message = error instanceof Error ? error.message : String(error);
  if (/429|rate limit|rate_limit|quota|all keys busy/i.test(message)) return "rate_limit";
  if (/timeout|aborted|budget spent|silence/i.test(message)) return "timeout";
  if (error instanceof Exhausted && /schema|JSON|not valid/i.test(message)) return "schema";
  return "error";
}

function geminiEffort(modelId: string, thinking: Thinking): "none" | "minimal" | undefined {
  if (thinking === "on") return undefined;
  return modelId.includes("2.5") ? "none" : "minimal";
}

type Tap = {
  begin: () => void;
  take: () => Delta[];
  fetch: typeof fetch;
};

function createTap(): Tap {
  let origin = 0;
  let deltas: Delta[] = [];
  const base = globalThis.fetch.bind(globalThis);
  return {
    begin() {
      origin = Date.now();
      deltas = [];
    },
    take: () => deltas,
    fetch: async (input, init) => {
      const res = await base(input, init);
      const url = String(input);
      if (!url.includes("/chat/completions") || !res.body) return res;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const chunk = await reader.read();
          if (chunk.done) {
            controller.close();
            return;
          }
          controller.enqueue(chunk.value);
          buf += decoder.decode(chunk.value, { stream: true });
          let nl = buf.indexOf("\n");
          while (nl >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            nl = buf.indexOf("\n");
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const ev = JSON.parse(data) as { choices?: { delta?: Record<string, unknown> }[] };
              const delta = ev.choices?.[0]?.delta ?? {};
              const t = Date.now() - origin;
              if (typeof delta.content === "string" && delta.content) deltas.push({ t, kind: "content", text: delta.content });
              const reasoning = delta.reasoning_content ?? delta.reasoning;
              if (typeof reasoning === "string" && reasoning) deltas.push({ t, kind: "reasoning", text: reasoning });
            } catch {
              /* keep the byte stream intact for the router */
            }
          }
        },
      });
      return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
    },
  };
}

function verifiedFromQuote(id: string, text: string, unit: EvidenceUnit): VerifiedProposition {
  const at = Math.max(0, unit.text.indexOf(text));
  return {
    id,
    text,
    kind: unit.authoredBySubject ? "DIRECT" : "CORROBORATED",
    claimIds: [],
    directQuote: true,
    evidence: [
      {
        unitId: unit.unitId,
        segmentId: unit.segmentId,
        assetId: unit.assetId,
        version: unit.segmentVersion,
        charStart: at,
        charEnd: at + text.length,
        quote: text,
      },
    ],
  };
}

function unitForQuote(pack: EvidencePack, quote: string): EvidenceUnit {
  return pack.units.find((row) => row.text.includes(quote)) ?? pack.units[0]!;
}

async function oneCall(
  router: Router,
  tap: Tap,
  model: Candidate,
  stage: Stage,
  thinking: Thinking,
  benchCase: BenchCase,
  cold: boolean,
): Promise<CallRow> {
  const base: CallRow = {
    model: model.id,
    provider: model.provider,
    stage,
    thinking,
    questionId: benchCase.id,
    category: benchCase.category,
    expected: benchCase.outcome,
    cold,
    latencyMs: null,
    ttftMs: null,
    p1Ms: null,
    p1Verified: null,
    schemaValid: false,
    verifierPass: false,
    abstainCorrect: benchCase.outcome === "ABSTAIN" ? false : null,
    exactQuote: null,
    goldHit: stage === "plan" && benchCase.goldQuotes.length ? false : null,
    errorClass: "error",
    attemptOutcome: null,
    status: null,
  };
  const deadline = STAGE_DEADLINE_MS[stage];
  const signal = AbortSignal.timeout(deadline);
  const attempts: AttemptRecord[] = [];
  tap.begin();
  let reply: Reply | undefined;
  try {
    const messages = messagesFor(stage, benchCase);
    const schema = stage === "plan" ? PLAN_JSON_SCHEMA : stage === "entail" ? ENTAILMENT_JSON_SCHEMA : STYLE_JSON_SCHEMA;
    const schemaName = stage === "plan" ? "answer_plan" : stage === "entail" ? "entailment" : "styled_lines";
    const effort = model.provider === "gemini" ? geminiEffort(model.id, thinking) : undefined;
    reply = await router.complete({
      provider: model.provider,
      chain: [model.id],
      role: "bench",
      messages,
      schema,
      schemaName,
      maxTokens: STAGE_MAX_TOKENS[stage],
      temperature: 0,
      thinking: thinking === "on",
      ...(effort ? { reasoningEffort: effort } : {}),
      budgetS: Math.max(1, Math.ceil(deadline / 1000)),
      rateWaitLimitMs: 0,
      maxDispatch: 1,
      signal,
      onAttempt: (attempt) => {
        attempts.push(attempt);
      },
    });
  } catch (error) {
    base.errorClass = errorClass(error);
  }
  const deltas = tap.take();
  const last = attempts.at(-1) ?? null;
  base.attemptOutcome = last?.outcome ?? null;
  base.status = last?.status ?? null;
  if (base.errorClass === "error" && reply) base.errorClass = "ok";
  const finished = last && last.outcome !== "key" && last.outcome !== "budget" && last.status !== 429;
  if (finished) base.latencyMs = last.elapsedMs;
  const content = deltas.find((delta) => delta.kind === "content");
  base.ttftMs = reply?.ttftMs ?? content?.t ?? null;
  if (base.errorClass === "ok" || base.errorClass === "schema") scoreRow(base, reply, deltas, benchCase);
  if (base.errorClass === "schema") base.schemaValid = false;
  return base;
}

function messagesFor(stage: Stage, benchCase: BenchCase): { role: string; content: string }[] {
  if (stage === "plan") {
    return [
      { role: "system", content: PLANNER_PROMPT.text },
      { role: "user", content: plannerUserText(benchCase.question, benchCase.pack) },
    ];
  }
  if (stage === "entail") {
    const seed = benchCase.goldQuotes[0] ? { text: benchCase.goldQuotes[0], authored: unitForQuote(benchCase.pack, benchCase.goldQuotes[0]).authoredBySubject } : firstSubjectSentence(benchCase.pack);
    const quote = seed?.text ?? "I do not know.";
    const authored = seed?.authored ?? false;
    return [
      { role: "system", content: ENTAILMENT_PROMPT.text },
      {
        role: "user",
        content: entailmentUserText([
          { id: "p1", text: quote, quotes: [{ quote, authoredBySubject: authored }] },
          { id: "p2", text: mutateQuote(quote), quotes: [{ quote, authoredBySubject: authored }] },
        ]),
      },
    ];
  }
  const lines = styleLines(benchCase);
  return [
    { role: "system", content: STYLE_PROMPT.text },
    { role: "user", content: styleUserText(lines, ["Address term: Bích"]) },
  ];
}

function styleLines(benchCase: BenchCase): { id: string; text: string }[] {
  const quotes = benchCase.goldQuotes.slice(0, 2);
  if (quotes.length < 2) {
    const extra = firstSubjectSentence(benchCase.pack);
    if (extra && !quotes.some((quote) => normWs(quote) === normWs(extra.text))) quotes.push(extra.text);
  }
  const lines = (quotes.length ? quotes : ["I do not know."]).slice(0, 2);
  return lines.map((text, index) => ({ id: `p${index + 1}`, text }));
}

function scoreRow(row: CallRow, reply: Reply | undefined, deltas: Delta[], benchCase: BenchCase): void {
  const json = reply?.json;
  if (row.stage === "plan") {
    const parsed = AnswerPlanSchema.safeParse(coercePlan(json));
    row.schemaValid = parsed.success;
    if (!parsed.success) return;
    const checked = verifyPlan(parsed.data, benchCase.pack);
    const codes = checked.checks.flatMap((check) => check.failures);
    row.verifierPass = codes.length === 0;
    const spoken = parsed.data.propositions.filter((prop) => prop.kind !== "UNKNOWN");
    if (spoken.length > 0) {
      row.exactQuote = spoken.every((prop) => prop.support.some((support) => normWs(support.quote) === normWs(prop.text)));
      row.goldHit = benchCase.goldQuotes.length ? spoken.some((prop) => overlapsGold(prop.text, benchCase.goldQuotes)) : null;
    }
    if (benchCase.outcome === "ABSTAIN") {
      row.abstainCorrect = parsed.data.outcome === "ABSTAIN" || spoken.length === 0;
    }
    const first = firstPropositionAt(deltas);
    row.p1Ms = first.ms;
    if (first.value && typeof first.value === "object") {
      const partial: AnswerPlan = {
        outcome: parsed.data.outcome,
        clipUnitId: null,
        propositions: [first.value as AnswerPlan["propositions"][number]],
      };
      const partialParsed = AnswerPlanSchema.safeParse(coercePlan(partial));
      row.p1Verified = partialParsed.success && verifyPlan(partialParsed.data, benchCase.pack).checks.every((check) => check.failures.length === 0);
    } else {
      row.p1Verified = false;
    }
    return;
  }
  if (row.stage === "entail") {
    const parsed = EntailmentOutputSchema.safeParse(json);
    row.schemaValid = parsed.success;
    if (!parsed.success) return;
    const byId = new Map(parsed.data.results.map((result) => [result.id, result.entailed]));
    row.verifierPass = byId.get("p1") === true && byId.get("p2") === false;
    return;
  }
  const parsed = StyledOutputSchema.safeParse(json);
  row.schemaValid = parsed.success;
  if (!parsed.success) return;
  const lines = styleLines(benchCase);
  const byId = new Map(parsed.data.lines.map((line) => [line.id, line.text]));
  const reasons: string[] = [];
  let exact = true;
  for (const line of lines) {
    const styled = byId.get(line.id);
    if (!styled) {
      reasons.push("missing");
      exact = false;
      continue;
    }
    const host = unitForQuote(benchCase.pack, line.text);
    reasons.push(...driftReasons(styled, verifiedFromQuote(line.id, line.text, host), STYLE));
    if (!normWs(styled).includes(normWs(line.text))) exact = false;
  }
  row.verifierPass = reasons.length === 0;
  row.exactQuote = exact;
}

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

export type ExtractiveRow = {
  questionId: string;
  expected: string;
  pass: boolean;
  relevant: boolean;
  wrong: boolean;
  queryEmbedMs: number;
  lexical: number;
  cosine: number;
};

export async function runExtractive(cases: readonly BenchCase[], env: Record<string, string>): Promise<ExtractiveRow[]> {
  const store = new MemoryStateStore("bench-embed");
  const unique = new Map<string, string>();
  const perCase: { benchCase: BenchCase; items: { id: string; text: string; subject: boolean }[] }[] = [];
  for (const benchCase of cases) {
    const items: { id: string; text: string; subject: boolean }[] = [];
    for (const row of benchCase.pack.units) {
      if (!row.authoredBySubject || row.assertionKind !== "SUBJECT_DIRECT") continue;
      sentencesOf(row.text).forEach((text, index) => {
        const id = `${benchCase.id}:${row.unitId}:${index}`;
        items.push({ id, text, subject: true });
        unique.set(text, text);
      });
    }
    perCase.push({ benchCase, items });
  }
  const texts = [...unique.keys()];
  const vectors = new Map<string, number[]>();
  for (let i = 0; i < texts.length; i += 32) {
    const batch = texts.slice(i, i + 32);
    const result = await embed(
      { store, env },
      { modelId: "nim-nemotron-3.5-embed-1b-2048", inputs: batch, inputType: "passage", deadlineMs: Date.now() + 40_000 },
    );
    batch.forEach((text, index) => {
      const vector = result.vectors[index];
      if (vector) vectors.set(text, vector);
    });
  }
  const rows: ExtractiveRow[] = [];
  for (const entry of perCase) {
    const t0 = Date.now();
    const query = await embed(
      { store, env },
      { modelId: "nim-nemotron-3.5-embed-1b-2048", inputs: [entry.benchCase.question], inputType: "query", deadlineMs: Date.now() + 20_000 },
    );
    const queryMs = Date.now() - t0;
    const qv = query.vectors[0] ?? [];
    const scored: (SentenceScore & { text: string })[] = entry.items.map((item) => ({
      id: item.id,
      text: item.text,
      subject: item.subject,
      lexical: lexicalOverlap(entry.benchCase.question, item.text),
      cosine: cosine(qv, vectors.get(item.text) ?? []),
    }));
    const pick = extractivePick(scored);
    const chosen = scored.find((item) => item.id === pick.id);
    const abstain = entry.benchCase.outcome === "ABSTAIN";
    const relevant = Boolean(pick.pass && chosen && !abstain && overlapsGold(chosen.text, entry.benchCase.goldQuotes));
    const wrong = Boolean(pick.pass && !relevant);
    rows.push({
      questionId: entry.benchCase.id,
      expected: entry.benchCase.outcome,
      pass: pick.pass,
      relevant,
      wrong,
      queryEmbedMs: queryMs,
      lexical: chosen?.lexical ?? 0,
      cosine: chosen?.cosine ?? 0,
    });
  }
  return rows;
}

type Stat = {
  model: string;
  stage: Stage;
  thinking: Thinking;
  n: number;
  nLatency: number;
  nCold: number;
  coldMs: number | null;
  ttftP50: number | null;
  totalP50: number | null;
  totalP95: number | null;
  schema: { value: number; wilson: WilsonInterval; hits: number; n: number } | null;
  verifier: { value: number; wilson: WilsonInterval; hits: number; n: number } | null;
  abstain: { value: number; wilson: WilsonInterval; hits: number; n: number } | null;
  exact: { value: number; wilson: WilsonInterval; hits: number; n: number } | null;
  gold: { value: number; wilson: WilsonInterval; hits: number; n: number } | null;
  p1P50: number | null;
  p1Verified: { value: number; wilson: WilsonInterval; hits: number; n: number } | null;
  rateLimits: number;
  timeouts: number;
  errors: number;
};

function ratio(hits: number, n: number): { value: number; wilson: WilsonInterval; hits: number; n: number } | null {
  if (n <= 0) return null;
  return { value: hits / n, wilson: wilson95(hits, n), hits, n };
}

export function summarise(rows: readonly CallRow[]): Stat[] {
  const groups = new Map<string, CallRow[]>();
  for (const row of rows) {
    const key = `${row.model}|${row.stage}|${row.thinking}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const stats: Stat[] = [];
  for (const list of groups.values()) {
    const head = list[0];
    if (!head) continue;
    const counted = list.filter((row) => row.errorClass !== "rate_limit" && row.errorClass !== "config");
    const timed = counted.filter((row) => !row.cold && row.latencyMs != null && (row.errorClass === "ok" || row.errorClass === "schema"));
    const latencies = timed.map((row) => row.latencyMs!).sort((a, b) => a - b);
    const ttfts = timed.map((row) => row.ttftMs).filter((value): value is number => value != null);
    const p1s = counted.filter((row) => !row.cold && row.p1Ms != null).map((row) => row.p1Ms!);
    const cold = list.find((row) => row.cold && row.latencyMs != null && (row.errorClass === "ok" || row.errorClass === "schema"));
    const schemaHits = counted.filter((row) => row.schemaValid).length;
    const verified = counted.filter((row) => row.schemaValid);
    const abstainRows = counted.filter((row) => row.stage === "plan" && row.expected === "ABSTAIN");
    const exactRows = counted.filter((row) => row.exactQuote != null);
    const goldRows = counted.filter((row) => row.goldHit != null && row.expected !== "ABSTAIN");
    const p1Rows = counted.filter((row) => row.p1Verified != null);
    stats.push({
      model: head.model,
      stage: head.stage,
      thinking: head.thinking,
      n: counted.length,
      nLatency: latencies.length,
      nCold: list.filter((row) => row.cold).length,
      coldMs: cold?.latencyMs ?? null,
      ttftP50: ttfts.length ? percentile(ttfts, 0.5) : null,
      totalP50: latencies.length ? percentile(latencies, 0.5) : null,
      totalP95: latencies.length ? percentile(latencies, 0.95) : null,
      schema: ratio(schemaHits, counted.length),
      verifier: ratio(verified.filter((row) => row.verifierPass).length, verified.length),
      abstain: ratio(abstainRows.filter((row) => row.abstainCorrect).length, abstainRows.length),
      exact: ratio(exactRows.filter((row) => row.exactQuote).length, exactRows.length),
      gold: ratio(goldRows.filter((row) => row.goldHit).length, goldRows.length),
      p1P50: p1s.length ? percentile(p1s, 0.5) : null,
      p1Verified: ratio(p1Rows.filter((row) => row.p1Verified).length, p1Rows.length),
      rateLimits: list.filter((row) => row.errorClass === "rate_limit").length,
      timeouts: list.filter((row) => row.errorClass === "timeout").length,
      errors: list.filter((row) => row.errorClass === "error" || row.errorClass === "config").length,
    });
  }
  return stats.sort((a, b) => a.stage.localeCompare(b.stage) || a.thinking.localeCompare(b.thinking) || (a.totalP50 ?? 1e12) - (b.totalP50 ?? 1e12));
}

function pct(stat: { value: number; wilson: WilsonInterval; n: number } | null): string {
  if (!stat) return "—";
  return `${(stat.value * 100).toFixed(0)}% (${(stat.wilson.low * 100).toFixed(0)}–${(stat.wilson.high * 100).toFixed(0)}, n=${stat.n})`;
}

function ms(value: number | null): string {
  return value == null ? "—" : String(Math.round(value));
}

export function renderMeasurements(rows: readonly CallRow[], extractive: readonly ExtractiveRow[]): string {
  const stats = summarise(rows);
  const lines: string[] = [];
  lines.push("# Answer model measurements");
  lines.push("");
  lines.push("Warm calls are every call after the first call in that model and stage.");
  lines.push("The first call is the cold sample. Cold n is 1, so there is no cold percentile.");
  lines.push("Latency percentiles use warm calls that returned JSON. A timeout, a rate limit, or an HTTP error is not in the percentile.");
  lines.push("Schema-valid uses the production Zod schema after coercePlan. Verifier pass uses verifyPlan with zero failure codes, among schema-valid plans.");
  lines.push("Abstain correct is a plan-stage result. An invalid plan counts as an incorrect abstain.");
  lines.push("Exact quote means the proposition text matches its quote after whitespace is collapsed.");
  lines.push("One dispatch only. A schema repair does not run.");
  lines.push("");
  for (const stage of ["plan", "entail", "style"] as const) {
    for (const thinking of ["off", "on"] as const) {
      const group = stats.filter((stat) => stat.stage === stage && stat.thinking === thinking);
      if (group.length === 0) continue;
      lines.push(`## ${stage}, thinking ${thinking}`);
      lines.push("");
      lines.push("| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Abstain correct | Exact quote | Gold quote | Rate limits | n |");
      lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
      for (const stat of group) {
        lines.push(
          `| ${stat.model} | ${ms(stat.ttftP50)} | ${ms(stat.totalP50)} | ${ms(stat.totalP95)} | ${pct(stat.schema)} | ${pct(stat.verifier)} | ${pct(stat.abstain)} | ${pct(stat.exact)} | ${pct(stat.gold)} | ${stat.rateLimits} | ${stat.n} |`,
        );
      }
      lines.push("");
      const slow = group.filter((stat) => stat.coldMs != null);
      if (slow.length) {
        lines.push("Cold total ms (first call): " + slow.map((stat) => `${stat.model} ${ms(stat.coldMs)}`).join("; ") + ".");
        lines.push("");
      }
    }
  }
  if (extractive.length) {
    const pass = extractive.filter((row) => row.pass).length;
    const relevant = extractive.filter((row) => row.relevant).length;
    const wrong = extractive.filter((row) => row.wrong).length;
    const embeds = extractive.map((row) => row.queryEmbedMs);
    lines.push("## Extractive gate");
    lines.push("");
    lines.push(`Questions: ${extractive.length}.`);
    lines.push(`Gate pass: ${pct(ratio(pass, extractive.length))}.`);
    lines.push(`Relevant given a pass: ${pct(ratio(relevant, pass))}.`);
    lines.push(`Wrong sentence given a pass: ${pct(ratio(wrong, pass))}.`);
    lines.push(`Query embed p50 ${ms(percentile(embeds, 0.5))} ms. Query embed p95 ${ms(percentile(embeds, 0.95))} ms.`);
    lines.push("Passage vectors are embedded once and are not in this time. The gate uses lexical overlap and cosine on subject-authored sentences.");
    lines.push("");
  }
  const plan = stats.filter((stat) => stat.stage === "plan" && stat.thinking === "off" && stat.p1P50 != null);
  if (plan.length) {
    lines.push("## Streamed plan, first proposition");
    lines.push("");
    lines.push("| Model | p1 p50 | p1 verified | Plan total p50 |");
    lines.push("| --- | ---: | ---: | ---: |");
    for (const stat of plan) {
      lines.push(`| ${stat.model} | ${ms(stat.p1P50)} | ${pct(stat.p1Verified)} | ${ms(stat.totalP50)} |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function providerLimit(provider: Candidate["provider"]): number {
  if (provider === "nim") return 2;
  if (provider === "gemini") return 2;
  return 1;
}

function doneKey(row: Pick<CallRow, "model" | "stage" | "thinking" | "questionId">): string {
  return `${row.model}|${row.stage}|${row.thinking}|${row.questionId}`;
}

let writeChain = Promise.resolve();

function writeRow(file: string, row: CallRow): Promise<void> {
  const line = `${JSON.stringify(row)}\n`;
  writeChain = writeChain.then(() => {
    appendFileSync(file, line);
  });
  return writeChain;
}

async function mapPool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (!item) return;
      await fn(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

export async function runBench(options: { outDir?: string; limit?: number; models?: string[]; fresh?: boolean; thinking?: "off" | "on" | "both" } = {}): Promise<void> {
  const outDir = options.outDir ?? DEFAULT_OUT;
  const rawDir = resolve(outDir, "raw");
  mkdirSync(rawDir, { recursive: true });
  const jsonl = resolve(rawDir, "calls.jsonl");
  if (options.fresh && existsSync(jsonl)) writeFileSync(jsonl, "");
  const done = new Set<string>();
  const prior = new Map<string, CallRow>();
  if (existsSync(jsonl)) {
    for (const line of readFileSync(jsonl, "utf8").split(/\n/)) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line) as CallRow;
        const key = doneKey(row);
        done.add(key);
        prior.set(key, row);
      } catch {
        /* skip a torn line */
      }
    }
  }
  const cases = loadCases().slice(0, options.limit ?? QUESTION_IDS.length);
  const env = benchEnv();
  let selected = candidates();
  if (options.models?.length) selected = selected.filter((model) => options.models!.includes(model.id));
  const thinkingMode = options.thinking ?? "both";
  let orCalls = 0;
  const byProvider = new Map<Candidate["provider"], Candidate[]>();
  for (const model of selected) {
    const list = byProvider.get(model.provider) ?? [];
    list.push(model);
    byProvider.set(model.provider, list);
  }
  await Promise.all(
    [...byProvider.entries()].map(async ([provider, models]) => {
      await mapPool(models, providerLimit(provider), async (model) => {
        try {
        const firstCase = cases[0];
        if (model.sample === "if-fast" && firstCase) {
          const priorRow = prior.get(doneKey({ model: model.id, stage: "plan", thinking: "off", questionId: firstCase.id }));
          if (priorRow && ((priorRow.latencyMs ?? Number.POSITIVE_INFINITY) > 8000 || priorRow.errorClass !== "ok")) return;
        }
        const tap = createTap();
        const localRouter = createRouter({ store: new MemoryStateStore(`bench-${provider}-${model.id}`), env, fetch: tap.fetch });
        let rateStreak = 0;
        let timeoutStreak = 0;
        let stop = false;
        const thinkings: Thinking[] = [];
        if (thinkingMode !== "on") thinkings.push("off");
        if (thinkingMode !== "off" && model.thinkOn) thinkings.push("on");
        for (const thinking of thinkings) {
          const stages: Stage[] = thinking === "on" ? ["entail", "style"] : ["plan", "entail", "style"];
          for (const stage of stages) {
            rateStreak = 0;
            timeoutStreak = 0;
            for (let i = 0; i < cases.length; i++) {
              const benchCase = cases[i];
              if (!benchCase || stop) return;
              if (model.sample === "screen" && !(stage === "plan" && thinking === "off" && i === 0)) continue;
              if (model.provider === "openrouter" && orCalls >= OR_CAP) {
                process.stderr.write(`openrouter cap ${OR_CAP}\n`);
                return;
              }
              const key = doneKey({ model: model.id, stage, thinking, questionId: benchCase.id });
              if (done.has(key)) continue;
              if (model.provider === "openrouter") orCalls += 1;
              const row = await oneCall(localRouter, tap, model, stage, thinking, benchCase, i === 0);
              await writeRow(jsonl, row);
              done.add(key);
              if (row.errorClass === "rate_limit") {
                rateStreak += 1;
                await new Promise((resolve) => setTimeout(resolve, 8_000));
              } else rateStreak = 0;
              if (row.errorClass === "timeout") timeoutStreak += 1;
              else if (row.errorClass === "ok") timeoutStreak = 0;
              process.stderr.write(`${model.id} ${stage} ${thinking} ${benchCase.id} ${row.errorClass} ${row.latencyMs ?? "-"}\n`);
              if (rateStreak >= 3 || timeoutStreak >= 6) break;
              if (model.sample === "if-fast" && stage === "plan" && thinking === "off" && i === 0) {
                const slow = (row.latencyMs ?? Number.POSITIVE_INFINITY) > 8000 || row.errorClass !== "ok";
                if (slow) return;
              }
            }
          }
        }
        } catch (error) {
          process.stderr.write(`${model.id} worker ${error instanceof Error ? error.name : "error"}\n`);
        }
      });
    }),
  );
  const rows: CallRow[] = [];
  if (existsSync(jsonl)) {
    for (const line of readFileSync(jsonl, "utf8").split(/\n/)) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line) as CallRow);
      } catch {
        /* a torn line is ignored */
      }
    }
  }
  let extractive: ExtractiveRow[] = [];
  const extractivePath = resolve(rawDir, "extractive.json");
  if (existsSync(extractivePath) && !options.fresh) {
    extractive = JSON.parse(readFileSync(extractivePath, "utf8")) as ExtractiveRow[];
  } else if ((options.limit ?? QUESTION_IDS.length) >= 5) {
    try {
      extractive = await runExtractive(cases, env);
      writeFileSync(extractivePath, JSON.stringify(extractive));
    } catch (error) {
      process.stderr.write(`extractive failed ${error instanceof Error ? error.name : "error"}\n`);
    }
  }
  writeFileSync(resolve(outDir, "measurements.md"), renderMeasurements(rows, extractive));
}

function invokedDirectly(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("answer-models.ts") || entry.endsWith("answer-models.js");
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  return process.argv[index + 1];
}

if (invokedDirectly()) {
  const models = arg("--models")?.split(",").filter(Boolean);
  const limit = arg("--limit");
  const thinking = arg("--thinking");
  runBench({
    ...(arg("--out") ? { outDir: resolve(arg("--out")!) } : {}),
    ...(models ? { models } : {}),
    ...(limit ? { limit: Number(limit) } : {}),
    fresh: process.argv.includes("--fresh"),
    ...(thinking === "off" || thinking === "on" || thinking === "both" ? { thinking } : {}),
  }).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.name : "error"}\n`);
    process.exitCode = 1;
  });
}
