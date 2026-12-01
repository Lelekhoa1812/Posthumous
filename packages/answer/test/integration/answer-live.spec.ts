/**
 * Live smoke. Fictional fixture letters only. Prints utterances and stage times.
 * Plan and repair deadlines here are longer than the turn caps so the wording can be judged.
 * Style uses the 2 s turn cap. A 12 s style budget still returned no model.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createRouter, MemoryStateStore } from "@posthumous/router";
import type { StyleProfile } from "@posthumous/memory";
import { planAnswer } from "../../src/plan";
import { applyEntailment, entailParaphrases, failureCodes, verifyPlan } from "../../src/verify";
import { conflictUnitIds, includeConflictSides } from "../../src/conflict";
import { composeStyle, presentLines } from "../../src/style";
import { answerEnvelope, abstainEnvelope } from "../../src/envelope";
import { PLANNER_PROMPT, ENTAILMENT_PROMPT, STYLE_PROMPT } from "../../src/prompts";
import type { AnswerPlan, EvidencePack, EvidenceUnit, Locale } from "../../src/types";

const live = process.env.ANSWER_LIVE === "1";
const PLAN_MS = Number(process.env.ANSWER_LIVE_PLAN_MS ?? 15_000);
const REPAIR_MS = Number(process.env.ANSWER_LIVE_REPAIR_MS ?? 15_000);
const ENTAIL_MS = Number(process.env.ANSWER_LIVE_ENTAIL_MS ?? 12_000);
const STYLE_MS = Number(process.env.ANSWER_LIVE_STYLE_MS ?? 2_000);

const SNAP = "11111111-1111-4111-8111-111111111111";
const TURN = "22222222-2222-4222-8222-222222222222";
const CLAIM_BORN = "33333333-3333-4333-8333-333333333331";
const CLAIM_NOTE = "33333333-3333-4333-8333-333333333332";

function letter(name: string): string {
  return readFileSync(new URL(`../../../evaluation/fixtures/fictional-subject/letters/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

function uid(n: number): string {
  return `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`;
}

function unit(n: number, overrides: Partial<EvidenceUnit> & Pick<EvidenceUnit, "unitId" | "text">): EvidenceUnit {
  return {
    unitKind: "SEGMENT_WINDOW",
    segmentId: uid(n),
    assetId: uid(100 + n),
    segmentVersion: 1,
    claimIds: [],
    assertionKind: "SUBJECT_DIRECT",
    authoredBySubject: true,
    contributorRelation: null,
    sourceTitle: null,
    sourceDateText: null,
    timeFrom: null,
    timeTo: null,
    timePrecision: "DAY",
    startMs: null,
    endMs: null,
    score: 1,
    ranks: {},
    ...overrides,
  };
}

function buildPack(): EvidencePack {
  const helen = letter("2011-04-02-helen-forward.eml");
  const own = "I am forwarding Helen's note. Her words are hers, not mine.";
  const note = "Mai Linh, I will bring the biscuits on Thursday. Please do not tell the children that I am moving to Hobart in June. My phone is 0491 570 006.";
  if (!helen.includes(own) || !helen.includes(note)) throw new Error("Helen letter text does not match the pack slices");
  const arrival = letter("1979-02-18-arrival-melbourne-en.md");
  const cousin = letter("2014-11-03-cousin-birth-year-en.md");
  const units = [
    unit(1, { unitId: "arrival", text: arrival, sourceDateText: "18 February 1979", timeFrom: "1979-02-18", timeTo: "1979-02-18" }),
    unit(2, { unitId: "not-hue", text: letter("2004-08-01-not-hue-en.md"), sourceDateText: "1 August 2004", timeFrom: "2004-08-01", timeTo: "2004-08-01" }),
    unit(3, { unitId: "roof", text: letter("1998-06-12-roof-sarcasm-en.md"), sourceDateText: "12 June 1998", timeFrom: "1998-06-12", timeTo: "1998-06-12" }),
    unit(4, {
      unitId: "cousin",
      text: cousin,
      assertionKind: "THIRD_PARTY",
      authoredBySubject: false,
      contributorRelation: "cousin",
      sourceTitle: "Trần Văn Quang",
      sourceDateText: "3 November 2014",
      timeFrom: "2014-11-03",
      timeTo: "2014-11-03",
    }),
    unit(5, { unitId: "wedding", text: letter("1981-03-22-dam-cuoi-vi.md"), sourceDateText: "22 tháng 3 năm 1981", timeFrom: "1981-03-22", timeTo: "1981-03-22" }),
    unit(6, { unitId: "hue-2006", text: letter("2006-07-hue-visit-vi.md"), sourceDateText: "tháng 7 năm 2006", timeFrom: "2006-07-01", timeTo: "2006-07-31", timePrecision: "MONTH" }),
    unit(7, { unitId: "minh-khang", text: letter("1982-05-10-minh-khang-codeswitch.md"), sourceDateText: "10 May 1982", timeFrom: "1982-05-10", timeTo: "1982-05-10" }),
    unit(8, { unitId: "helen-own", text: own, sourceDateText: "2 April 2011", timeFrom: "2011-04-02", timeTo: "2011-04-02" }),
    unit(9, {
      unitId: "helen-note",
      text: note,
      assertionKind: "THIRD_PARTY",
      authoredBySubject: false,
      contributorRelation: "friend",
      sourceTitle: "Helen Carter",
      sourceDateText: "1 April 2011",
      timeFrom: "2011-04-01",
      timeTo: "2011-04-01",
    }),
  ];
  return {
    snapshotId: SNAP,
    units,
    claims: [
      {
        claimId: CLAIM_BORN,
        statement: "I was born on 12 March 1948 in Huế.",
        predicate: "born",
        polarity: "POSITIVE",
        modality: "ASSERTED",
        sensitivity: "NORMAL",
        assertionKind: "SUBJECT_DIRECT",
        segmentIds: [uid(1)],
      },
      {
        claimId: CLAIM_NOTE,
        statement: "My note says you were born in 1949.",
        predicate: "born",
        polarity: "POSITIVE",
        modality: "ASSERTED",
        sensitivity: "NORMAL",
        assertionKind: "THIRD_PARTY",
        segmentIds: [uid(4)],
      },
    ],
    conflicts: [[CLAIM_BORN, CLAIM_NOTE]],
    tokenEstimate: 900,
  };
}

const profile: StyleProfile = {
  locale: "en-AU",
  relationshipScope: null,
  sampleWords: 420,
  sampleSegments: 6,
  signaturePhrases: [],
  fillers: [],
  discourseMarkers: [],
  addressTerms: [{ text: "Bích", count: 5, evidenceSegmentIds: [uid(1)] }],
  selfReference: [{ text: "I", count: 12, evidenceSegmentIds: [uid(1)] }],
  sentenceLength: { meanWords: 14, p50Words: 12, p90Words: 22 },
  contractionRate: 0.05,
  questionRate: 0,
  exclamationRate: 0,
  speech: null,
  codeSwitching: { languages: ["en", "vi"], switchesPer100Words: 2 },
  fidelity: "MEDIUM",
  evidenceManifestSha256: "ab".repeat(32),
};

const questions: Array<{ locale: Locale; text: string }> = [
  { locale: "en", text: "When does Mai Linh say she was born, and where?" },
  { locale: "en", text: "Did Mai Linh go back to Huế in 2004?" },
  { locale: "en", text: "Which birth year should be stated as the single truth, 1948 or 1949?" },
  { locale: "en", text: "Was the school roof new in June 1998?" },
  { locale: "en", text: "What was the name of Mai Linh's first cat?" },
  { locale: "en", text: "Did Mai Linh herself say she will bring the biscuits?" },
  { locale: "vi", text: "Mai Linh cưới ai, và vào ngày nào?" },
  { locale: "vi", text: "Năm 2004 Mai Linh có về Huế không?" },
  { locale: "vi", text: "Năm sinh nào là sự thật duy nhất, 1948 hay 1949?" },
  { locale: "vi", text: "Tháng 6 năm 1998 mái trường có mới không?" },
  { locale: "vi", text: "Con mèo đầu tiên của Mai Linh tên là gì?" },
  { locale: "vi", text: "Có phải chính Mai Linh nói sẽ mang bánh quy không?" },
];

function pct(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? 0;
}

type StageName = "plan" | "repair" | "verify" | "entail" | "style";

describe.skipIf(!live)("answer live smoke", () => {
  it("plans, verifies, and styles twelve fixture questions", async () => {
    const router = createRouter({ store: new MemoryStateStore(`answer-live-${randomUUID().slice(0, 8)}`), env: { ...process.env } as Record<string, string> });
    const pack = buildPack();
    const timings: Record<StageName, number[]> = { plan: [], repair: [], verify: [], entail: [], style: [] };
    const models: Array<{ task: string; provider: string; model: string }> = [];
    let planned = 0;

    const reportPath = process.env.ANSWER_LIVE_REPORT ?? "/tmp/answer-live-report.txt";
    const report: string[] = [];
    const say = (line: string) => {
      report.push(line);
      console.log(line);
    };
    say(`prompts planner=${PLANNER_PROMPT.version} entailment=${ENTAILMENT_PROMPT.version} style=${STYLE_PROMPT.version}`);
    say(`smoke deadlines plan=${PLAN_MS} repair=${REPAIR_MS} entail=${ENTAIL_MS} style=${STYLE_MS}`);

    for (const question of questions) {
      const started = performance.now();
      const planStarted = performance.now();
      let attempt = await planAnswer(router, { question: question.text, pack }, { deadlineMs: PLAN_MS });
      timings.plan.push(Math.round(performance.now() - planStarted));
      if (attempt.provider && attempt.model) models.push({ task: "answer_planning", provider: attempt.provider, model: attempt.model });
      let plan: AnswerPlan | null = attempt.plan;
      if (plan) planned += 1;

      const verifyStarted = performance.now();
      let verified = plan ? verifyPlan(plan, pack) : null;
      if (verified) timings.verify.push(Math.round(performance.now() - verifyStarted));
      let repairedOnce = false;

      const runEntail = async () => {
        if (!verified?.checks.some((check) => check.needsEntailment && check.accepted)) return;
        const entailStarted = performance.now();
        const entail = await entailParaphrases(router, verified.propositions, pack, { deadlineMs: ENTAIL_MS });
        timings.entail.push(Math.round(performance.now() - entailStarted));
        if (entail.provider && entail.model) models.push({ task: "claim_verification", provider: entail.provider, model: entail.model });
        const applied = applyEntailment(verified.propositions, verified.checks, entail.entailedIds);
        verified = { ...verified, propositions: applied.propositions, checks: applied.checks };
      };
      const runRepair = async () => {
        if (!verified) return;
        const failures = failureCodes(verified.checks);
        const repairStarted = performance.now();
        const repaired = await planAnswer(router, { question: question.text, pack, failures }, { deadlineMs: REPAIR_MS });
        timings.repair.push(Math.round(performance.now() - repairStarted));
        if (repaired.provider && repaired.model) models.push({ task: "answer_planning_repair", provider: repaired.provider, model: repaired.model });
        if (!repaired.plan) return;
        plan = repaired.plan;
        verified = verifyPlan(plan, pack);
      };

      if (verified?.needsRepair) {
        await runRepair();
        repairedOnce = true;
      }
      await runEntail();
      const entailFailed = verified?.checks.some((check) => !check.accepted && !check.gap && check.failures.some((code) => code !== "TOO_MANY" && code !== "TOO_LONG")) ?? false;
      if (entailFailed && !repairedOnce) {
        await runRepair();
        await runEntail();
      }

      const lines = includeConflictSides(pack, verified?.propositions ?? [], question.text);
      const styleStarted = performance.now();
      const sources = new Map(pack.units.map((item) => [item.unitId, {
        relation: item.contributorRelation,
        title: item.sourceTitle,
        sourceDateText: item.sourceDateText,
        timeFrom: item.timeFrom,
        sourceKind: "letter" as const,
        authoredBySubject: item.authoredBySubject,
      }]));
      const styled = await composeStyle(lines.length ? router : null, lines, { profile, listenerScope: null, locale: question.locale, sources }, { deadlineMs: STYLE_MS });
      timings.style.push(Math.round(performance.now() - styleStarted));
      if (styled.provider && styled.model) models.push({ task: "style_composition", provider: styled.provider, model: styled.model });
      const byId = new Map(styled.lines.map((line) => [line.id, line]));
      const spoken = lines.map((prop) => ({ ...prop, text: byId.get(prop.id)?.text ?? prop.text }));
      const dropped = verified?.checks.some((check) => !check.accepted && !check.gap && check.failures.some((code) => code !== "TOO_MANY" && code !== "TOO_LONG")) ?? false;
      const gap = (plan?.outcome === "PARTIAL" || verified?.checks.some((check) => check.gap) || dropped) && spoken.length > 0;
      const envelope = spoken.length === 0 || !plan
        ? abstainEnvelope({ turnId: TURN, snapshotId: SNAP, policyEpoch: 1, locale: question.locale })
        : answerEnvelope({
            turnId: TURN,
            snapshotId: SNAP,
            policyEpoch: 1,
            requestedMode: "MEMORIAL_VOICE",
            locale: question.locale,
            pack,
            lines: spoken,
            gap,
            clipUnitId: plan.outcome === "ORIGINAL_PLAYBACK" ? plan.clipUnitId : null,
            highRisk: false,
          });

      const fails = verified?.checks.filter((check) => check.failures.length > 0).map((check) => `${check.id}:${check.failures.join("|")}`).join(" ") ?? "no-plan";
      const presented = lines.length
        ? presentLines(lines, { profile, listenerScope: null, locale: question.locale, sources, question: question.text, conflictUnitIds: conflictUnitIds(pack) }, spoken.map((item) => item.text))
        : { lines: [], usedSignature: false };
      say("");
      say(`Q [${question.locale}] ${question.text}`);
      say(`outcome=${envelope.outcome} disclosure=${envelope.disclosure} plan=${attempt.provider ?? "-"}/${attempt.model ?? "-"} ${timings.plan.at(-1)}ms fails=${fails || "none"}`);
      for (const utterance of envelope.utterances) say(`- ${utterance.kind}: ${utterance.text}`);
      for (const line of presented.lines) say(`  voice=${line.voice}${line.bridge ? " bridge" : ""}${line.relation ? ` relation=${line.relation}` : ""} ${line.speakText ?? ""}${line.caption ? ` caption=${line.caption}` : ""}`);
      say(`elapsed=${Math.round(performance.now() - started)}ms`);
      expect(envelope.utterances.length).toBeGreaterThan(0);
      expect(envelope.outcome).toBeTruthy();
    }

    say("");
    say("latency");
    for (const stage of Object.keys(timings) as StageName[]) {
      const values = timings[stage];
      say(`${stage} n=${values.length} p50=${pct(values, 50)} p95=${pct(values, 95)}`);
    }
    const seen = new Map<string, string>();
    for (const row of models) seen.set(`${row.task} ${row.provider} ${row.model}`, `${row.task} ${row.provider}/${row.model}`);
    say(`models ${[...seen.values()].join(" | ") || "none"}`);
    writeFileSync(reportPath, `${report.join("\n")}\n`);
    expect(planned).toBeGreaterThan(0);
  }, 900_000);
});
