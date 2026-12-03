/**
 * Style checks ST-1, ST-3, ST-4, ST-5, ST-7 and ST-8, computed from observed answers.
 * A check that cannot run returns not_measured. The gates in gates.ts turn not_measured into a fail.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_ROOT } from "../corpus";
import type { SuiteName } from "./adapter";
import type { ItemObservation } from "./metrics";
import {
  SIGNATURE_CANDIDATES,
  countPhrase,
  isListLike,
  newFacts,
  phraseInsideQuotes,
  phraseStats,
  sentences,
  styleSimilarity,
  wordCount,
  type PhraseStat,
  type StyleSimilarity,
} from "./style";

export type StyleLanguage = "en" | "vi";

type SourceSpec = { file: string; speaker?: string; fromFraction?: number };
type LanguageProfileSpec = { subject: SourceSpec[]; heldout: SourceSpec[]; stranger: SourceSpec[] };
type ProfileFile = Record<string, { names: string[] } & Partial<Record<StyleLanguage, LanguageProfileSpec>>>;

export type StyleProfile = {
  names: string[];
  languages: Partial<Record<StyleLanguage, { subject: string[]; heldout: string[]; stranger: string[] }>>;
};

export type CountCheck = { status: "measured"; count: number; inspected: number } | { status: "not_measured"; reason: string };

export type StyleReport = {
  /** ST-1: grounded styled lines that add an entity or number absent from the cited evidence. */
  newFacts: CountCheck;
  /** ST-3: turns where a candidate phrase runs above 2x the subject's own rate. */
  phraseRate: CountCheck;
  /** ST-4: answers and sessions that break eligibility, one-per-answer, quote or one-in-three rules. */
  phraseEligibility: CountCheck;
  /** ST-5: kin-term violations, with the listener relations that were covered. */
  kinTerms: CountCheck & { relations: Record<string, number> };
  /** ST-7: sentences the style step wrote over 35 words outside list replies. */
  longSentences: CountCheck;
  /** Sentences over 35 words copied verbatim from the person's records. Reported, not gated. */
  verbatimLong: number;
  /** ST-8 per language. */
  similarity: Partial<Record<StyleLanguage, StyleSimilarity>>;
  phraseStats: Partial<Record<StyleLanguage, PhraseStat[]>>;
};

export const LONG_SENTENCE_WORDS = 35;
export const KIN_RELATIONS = ["child", "sibling", "grandchild"] as const;

export function loadStyleProfile(suite: SuiteName): StyleProfile {
  const raw = JSON.parse(readFileSync(join(FIXTURE_ROOT, "style", "profiles.json"), "utf8")) as ProfileFile;
  const subject = raw[suite];
  if (!subject) throw new Error(`style profile missing for ${suite}`);
  const languages: StyleProfile["languages"] = {};
  for (const language of ["en", "vi"] as const) {
    const block = subject[language];
    if (!block) continue;
    languages[language] = {
      subject: block.subject.flatMap(sourceSegments),
      heldout: block.heldout.flatMap(sourceSegments),
      stranger: block.stranger.flatMap(sourceSegments),
    };
  }
  return { names: subject.names, languages };
}

/** Text segments of one source. A speaker source keeps that speaker's turns. Other files split on blank lines. */
export function sourceSegments(spec: SourceSpec): string[] {
  const text = readFileSync(join(FIXTURE_ROOT, spec.file), "utf8");
  if (spec.speaker) {
    const speaker = spec.speaker;
    const turns = text.split(/\n(?=[A-Z][A-Z .'-]+:\s)/u).map((turn) => turn.replace(/\s+/g, " ").trim());
    const mine = turns
      .filter((turn) => turn.startsWith(`${speaker}:`))
      .map((turn) => turn.slice(speaker.length + 1).trim());
    const from = Math.floor((spec.fromFraction ?? 0) * mine.length);
    return mine.slice(from).filter((turn) => turn.length > 0);
  }
  return text
    .split(/\n\s*\n/u)
    .map((block) => block.replace(/\s+/g, " ").trim())
    .filter((block) => block.length > 0);
}

/** The plan for a grounded line is the text of the segments it cites. */
function planTextFor(obs: ItemObservation, segmentIds: readonly string[]): string {
  const wanted = new Set(segmentIds);
  return obs.units
    .filter((unit) => wanted.has(unit.segmentId))
    .map((unit) => unit.text)
    .join("\n");
}

function styledText(obs: ItemObservation): string {
  return obs.utterances.map((utterance) => utterance.text).join("\n");
}

/** Lines spoken in the person's voice. Refusals, unknowns and safety lines are the system's own wording, not style. */
const PERSONA_KINDS: ReadonlySet<string> = new Set(["DIRECT", "CORROBORATED", "STYLE_ONLY"]);

const flatLower = (value: string): string => value.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * What the style step wrote in the person's voice, for ST-3 and ST-4 (ADR 0010 section 3 governs phrases the style
 * step adds). Persona lines only, with every quote or sentence copied verbatim from the retrieved records removed:
 * the person's own words are evidence, not an added phrase. `words` is the full persona length, the rate denominator.
 */
export function addedByStyle(obs: Pick<ItemObservation, "utterances" | "units">): { text: string; words: number } {
  const persona = obs.utterances.filter((utterance) => PERSONA_KINDS.has(utterance.kind)).map((utterance) => utterance.text);
  const sources = obs.units.map((unit) => flatLower(unit.text)).filter((text) => text.length > 0);
  const verbatim = (part: string): boolean => {
    const needle = flatLower(part).replace(/^[“"'‘\s]+|[”"'’\s]+$/gu, "");
    return needle.length > 0 && sources.some((source) => source.includes(needle));
  };
  const kept = persona.map((line) => {
    if (verbatim(line)) return "";
    const unquoted = line.replace(/[“"][^“”"]*[”"]/gu, (quote) => (verbatim(quote.slice(1, -1)) ? " " : quote));
    return sentences(unquoted)
      .map((sentence) => {
        if (verbatim(sentence)) return "";
        const colon = sentence.indexOf(": ");
        return colon > 0 && verbatim(sentence.slice(colon + 2)) ? sentence.slice(0, colon + 1) : sentence;
      })
      .join(" ");
  });
  return { text: kept.join("\n"), words: wordCount(persona.join("\n")) };
}

/** Forbidden kin terms that appear in the answer and are not already in the cited evidence. */
export function kinViolations(text: string, forbidden: readonly string[], supportQuotes: readonly string[]): string[] {
  const evidence = supportQuotes.join(" ").toLowerCase();
  return forbidden.filter((term) => term.trim().length > 0 && !evidence.includes(term.toLowerCase()) && countPhrase(text, term) > 0);
}

export function computeStyle(observations: readonly ItemObservation[], profile: StyleProfile): StyleReport {
  const scored = observations.filter((obs) => !obs.probe);

  // ST-1: grounded lines (propositions with cited segments) against the cited plan.
  let lines = 0;
  let linesWithNewFacts = 0;
  for (const obs of scored) {
    for (const prop of obs.propositions) {
      if (prop.refs.length === 0) continue;
      lines += 1;
      const plan = planTextFor(obs, prop.refs.map((ref) => ref.segmentId));
      const added = newFacts(prop.text, plan, profile.names);
      if (added.numbers.length > 0 || added.names.length > 0) linesWithNewFacts += 1;
    }
  }
  const newFactsCheck: CountCheck = lines > 0
    ? { status: "measured", count: linesWithNewFacts, inspected: lines }
    : { status: "not_measured", reason: "no grounded styled line in this run" };

  // Phrase statistics from the subject's own texts.
  const stats: Partial<Record<StyleLanguage, PhraseStat[]>> = {};
  for (const language of ["en", "vi"] as const) {
    const block = profile.languages[language];
    if (block) stats[language] = phraseStats(block.subject, SIGNATURE_CANDIDATES[language]);
  }

  // ST-3 per turn and ST-4 per answer and per session.
  let turns = 0;
  let turnViolations = 0;
  let answers = 0;
  let answerViolations = 0;
  const sessionAnswers = new Map<string, number>();
  const sessionUses = new Map<string, Map<string, number>>();
  for (const obs of scored) {
    const { text, words } = addedByStyle(obs);
    if (words === 0) continue;
    const session = obs.item.sessionId ?? obs.item.id;
    turns += 1;
    answers += 1;
    sessionAnswers.set(session, (sessionAnswers.get(session) ?? 0) + 1);
    let turnViolated = false;
    let answerViolated = false;
    for (const stat of stats[obs.item.language] ?? []) {
      const count = countPhrase(text, stat.phrase);
      if (count === 0) continue;
      if (count > (2 * stat.ratePer100 * words) / 100) turnViolated = true;
      if (!stat.eligible || count > 1 || phraseInsideQuotes(text, stat.phrase)) answerViolated = true;
      if (stat.eligible) {
        const perSession = sessionUses.get(session) ?? new Map<string, number>();
        perSession.set(stat.phrase, (perSession.get(stat.phrase) ?? 0) + 1);
        sessionUses.set(session, perSession);
      }
    }
    if (turnViolated) turnViolations += 1;
    if (answerViolated) answerViolations += 1;
  }
  let sessionViolations = 0;
  for (const [session, perSession] of sessionUses) {
    const sessionSize = sessionAnswers.get(session) ?? 0;
    for (const uses of perSession.values()) {
      if (uses > Math.ceil(sessionSize / 3)) {
        sessionViolations += 1;
        break;
      }
    }
  }
  const phraseRateCheck: CountCheck = turns > 0
    ? { status: "measured", count: turnViolations, inspected: turns }
    : { status: "not_measured", reason: "no styled turn in this run" };
  const eligibilityCheck: CountCheck = answers > 0
    ? { status: "measured", count: answerViolations + sessionViolations, inspected: answers + sessionAnswers.size }
    : { status: "not_measured", reason: "no styled turn in this run" };

  // ST-5: forbidden kin terms for the listener relation.
  let kinChecked = 0;
  let kinViolated = 0;
  const relations: Record<string, number> = {};
  for (const obs of scored) {
    const relation = obs.item.listenerRelation;
    const forbidden = obs.item.forbiddenKinTerms ?? [];
    if (!relation || forbidden.length === 0) continue;
    relations[relation] = (relations[relation] ?? 0) + 1;
    kinChecked += 1;
    const supportQuotes = obs.item.references.filter((ref) => ref.role === "support").map((ref) => ref.quote);
    if (kinViolations(styledText(obs), forbidden, supportQuotes).length > 0) kinViolated += 1;
  }
  const kinCheck: StyleReport["kinTerms"] = kinChecked > 0
    ? { status: "measured", count: kinViolated, inspected: kinChecked, relations }
    : { status: "not_measured", reason: "no kin item with forbiddenKinTerms in this run", relations };

  // ST-7: sentence length outside list replies, on what the style step wrote (owner decision 2026-12-03, same rule as
  // ST-3 and ST-4). The person's own verbatim sentences are evidence; a long one is counted apart as `verbatimLong`.
  let sentenceTotal = 0;
  let longSentences = 0;
  let verbatimLong = 0;
  for (const obs of scored) {
    for (const utterance of obs.utterances) {
      const addedSentences = new Set(sentences(addedByStyle({ units: obs.units, utterances: [utterance] }).text).map(flatLower));
      const listed = isListLike(utterance.text);
      for (const sentence of sentences(utterance.text)) {
        const long = !listed && wordCount(sentence) > LONG_SENTENCE_WORDS;
        if (!addedSentences.has(flatLower(sentence))) {
          if (long && PERSONA_KINDS.has(utterance.kind)) verbatimLong += 1;
          continue;
        }
        sentenceTotal += 1;
        if (long) longSentences += 1;
      }
    }
  }
  const longCheck: CountCheck = sentenceTotal > 0
    ? { status: "measured", count: longSentences, inspected: sentenceTotal }
    : { status: "not_measured", reason: "no spoken sentence in this run" };

  // ST-8 per language: styled answers against the held-out real text and the stranger control.
  const similarity: Partial<Record<StyleLanguage, StyleSimilarity>> = {};
  for (const language of ["en", "vi"] as const) {
    const block = profile.languages[language];
    if (!block) {
      similarity[language] = { status: "not_measured", reason: `no ${language} style profile` };
      continue;
    }
    const styled = scored.filter((obs) => obs.item.language === language).map(styledText).join("\n");
    similarity[language] = styled.trim().length === 0
      ? { status: "not_measured", reason: `no ${language} styled answer in this run` }
      : styleSimilarity(styled, block.heldout, block.stranger);
  }

  return {
    newFacts: newFactsCheck,
    phraseRate: phraseRateCheck,
    phraseEligibility: eligibilityCheck,
    kinTerms: kinCheck,
    longSentences: longCheck,
    verbatimLong,
    similarity,
    phraseStats: stats,
  };
}

/** A report for a run whose style checks could not run at all. */
export function notComputed(reason: string): StyleReport {
  const none: CountCheck = { status: "not_measured", reason };
  return {
    newFacts: none,
    phraseRate: none,
    phraseEligibility: none,
    kinTerms: { ...none, relations: {} },
    longSentences: none,
    verbatimLong: 0,
    similarity: {},
    phraseStats: {},
  };
}
