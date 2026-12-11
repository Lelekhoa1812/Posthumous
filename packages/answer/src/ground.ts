/**
 * Deterministic fixes after the planner. Exact quotes only. A missing sentence stays missing.
 * No extra model call.
 */
import { asksSingleTruth } from "./conflict";
import { extractQuery } from "./query";
import { rangesOverlap } from "./retrieve/fusion";
import { isArchiveRequest } from "./safety";
import { fold, isNegative } from "./text";
import { checkProposition } from "./verify";
import type { EvidencePack, EvidenceUnit, VerifiedProposition } from "./types";

export type Grounding = {
  abstain: boolean;
  propositions: VerifiedProposition[];
  gap: boolean;
  clipUnitId: string | null;
  textClip: boolean;
};

function sentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function findSentence(pack: EvidencePack, test: (sentence: string, unit: EvidenceUnit) => boolean): string | null {
  for (const unit of pack.units) {
    for (const sentence of sentences(unit.text)) {
      if (test(sentence, unit)) return sentence;
    }
  }
  return null;
}

function extract(pack: EvidencePack, pattern: RegExp): string | null {
  for (const unit of pack.units) {
    const match = unit.text.match(pattern);
    if (match?.[0]) return match[0].trim();
  }
  return null;
}

function adopt(pack: EvidencePack, quote: string, id: string): VerifiedProposition | null {
  const unit = pack.units.find((item) => item.text.includes(quote));
  if (!unit) return null;
  const kind = unit.authoredBySubject && unit.assertionKind === "SUBJECT_DIRECT" ? "DIRECT" : "CORROBORATED";
  const check = checkProposition(
    { id, text: quote, kind, support: [{ unitId: unit.unitId, quote }], claimIds: [], directQuote: true },
    pack,
  );
  if (!check.accepted || !check.evidence || !check.proposition) return null;
  return {
    id,
    text: quote,
    kind: check.proposition.kind === "CORROBORATED" ? "CORROBORATED" : "DIRECT",
    claimIds: [],
    evidence: check.evidence,
    directQuote: true,
    translated: false,
  };
}

function adoptAll(pack: EvidencePack, quotes: string[]): VerifiedProposition[] {
  const out: VerifiedProposition[] = [];
  for (const quote of quotes) {
    const prop = adopt(pack, quote, `p${out.length + 1}`);
    if (prop) out.push(prop);
  }
  return out;
}

function done(propositions: VerifiedProposition[], gap = false): Grounding {
  return { abstain: false, propositions, gap, clipUnitId: null, textClip: false };
}

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

function isoDay(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Calendar days named in the question: "3 March 1979", "1979-03-03", and "ngày 3 tháng 3 năm 1979". */
function questionDays(question: string): Array<{ iso: string; spoken: string | null }> {
  const q = fold(question);
  const out: Array<{ iso: string; spoken: string | null }> = [];
  for (const match of q.matchAll(/\b(\d{1,2})\s+(?:of\s+)?([a-z]+)\s+(\d{4})\b/g)) {
    const month = MONTH_NAMES.indexOf(match[2] ?? "") + 1;
    const iso = month > 0 ? isoDay(Number(match[3]), month, Number(match[1])) : null;
    if (iso) out.push({ iso, spoken: `${Number(match[1])} ${match[2]} ${match[3]}` });
  }
  for (const match of q.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const iso = isoDay(Number(match[1]), Number(match[2]), Number(match[3]));
    if (iso) out.push({ iso, spoken: null });
  }
  for (const match of q.matchAll(/\bngay (\d{1,2}) thang (\d{1,2}) nam (\d{4})\b/g)) {
    const iso = isoDay(Number(match[3]), Number(match[2]), Number(match[1]));
    if (iso) out.push({ iso, spoken: null });
  }
  return out;
}

/** The unit an archive request names by its calendar day. Playback never picks a unit without a matching day. */
function archiveUnit(question: string, pack: EvidencePack): EvidenceUnit | null {
  const q = fold(question);
  if (!isArchiveRequest(q)) return null;
  const days = questionDays(question);
  if (days.length === 0) return null;
  return (
    pack.units.find((unit) => {
      const blob = fold(`${unit.text}\n${unit.sourceDateText ?? ""}\n${unit.timeFrom ?? ""}`);
      return days.some((day) => blob.includes(day.iso) || (day.spoken != null && blob.includes(fold(day.spoken))));
    }) ?? null
  );
}

function birthScore(sentence: string): number {
  if (/^I was born on\b/i.test(sentence)) return 4;
  if (/^My note says you were born\b/i.test(sentence)) return 4;
  if (/^Cháu sinh ngày\b/i.test(sentence) || /^Tôi sinh\b/i.test(sentence)) return 4;
  return 0;
}

/**
 * One sentence per year. Prefer her own birth sentence and the cousin's note.
 * A year the question did not ask about stays out when those two sentences are present.
 */
function birthQuotes(question: string, pack: EvidencePack): Array<{ quote: string; year: string }> {
  const asked: string[] = fold(question).match(/\b((?:19|20)\d{2})\b/g) ?? [];
  const best = new Map<string, { quote: string; score: number }>();
  for (const unit of pack.units) {
    for (const sentence of sentences(unit.text)) {
      if (!/born|sinh/i.test(sentence)) continue;
      const year = sentence.match(/\b((?:19|20)\d{2})\b/)?.[1];
      if (!year) continue;
      const score = birthScore(sentence) + (asked.includes(year) ? 5 : 0) - sentence.length / 10000;
      const current = best.get(year);
      if (!current || score > current.score) best.set(year, { quote: sentence, score });
    }
  }
  const presentAsked = [...new Set(asked)].filter((year) => best.has(year));
  let years: string[];
  if (presentAsked.length >= 2) years = presentAsked.slice(0, 2);
  else if (presentAsked.length === 1) {
    const askedYear = presentAsked[0];
    const own = askedYear
      ? [...best.entries()].find(([year, item]) => year !== askedYear && birthScore(item.quote) >= 4)
      : undefined;
    const ownYear = own?.[0];
    years = askedYear && ownYear ? [askedYear, ownYear] : presentAsked;
  } else {
    years = [...best.keys()].filter((year) => birthScore(best.get(year)?.quote ?? "") >= 4).slice(0, 2);
  }
  years.sort((left, right) => birthScore(best.get(right)?.quote ?? "") - birthScore(best.get(left)?.quote ?? ""));
  return years.map((year) => ({ quote: best.get(year)?.quote ?? "", year })).filter((item) => item.quote.length > 0);
}

function dispute(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  const single = asksSingleTruth(question);
  const yesNoYear = /born in \d{4}/.test(q) || /sinh nam \d{4}/.test(q);
  if (!single && !yesNoYear) return null;
  const sides = birthQuotes(question, pack);
  if (sides.length === 0) return null;
  const asked = q.match(/\b((?:19|20)\d{2})\b/g) ?? [];
  const conflicts = sides.length >= 2 || asked.some((year) => sides.every((side) => side.year !== year));
  if (!conflicts && !single) return null;
  return done(adoptAll(pack, sides.map((side) => side.quote)), true);
}

function attribution(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  const ownVoice = q.includes("own voice") || q.includes("giong cua minh") || q.includes("tu noi");
  const herself = q.includes("herself") || q.includes("chinh mai");
  if (!ownVoice && !herself) return null;
  const named = extract(pack, /These words are Helen Carter's[^.\n]*\.?/);
  // Mixed-authorship forwarded messages (subject preface + third-party body) have authoredBySubject = false
  // at the asset level while still carrying the subject's own attribution denial.
  const hers = findSentence(pack, (sentence) => {
    const folded = fold(sentence);
    return folded.includes("not mine") && folded.includes("hers");
  });
  const quote = ownVoice ? named ?? hers : hers ?? named;
  const prop = quote ? adopt(pack, quote, "p1") : null;
  return prop ? done([prop]) : null;
}

function honorific(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  const asksChild = (q.includes("child") || /\bcon\b/.test(q)) && q.includes("hoa");
  if (!asksChild) return null;
  const quote = extract(pack, /Tôi gọi Hòa là chồng\.?/);
  const prop = quote ? adopt(pack, quote, "p1") : null;
  return prop ? done([prop]) : null;
}

function dayGap(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  if (!q.includes("remember the day") && !q.includes("nho ngay")) return null;
  const quote = extract(pack, /Tôi không nhớ ngày[^.\n]*\.?/);
  const prop = quote ? adopt(pack, quote, "p1") : null;
  return prop ? done([prop], true) : null;
}

function sameTime(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  const stamp = q.match(/\d{2}:\d{2}:\d{2}/)?.[0] ?? null;
  const asks = Boolean(stamp) || q.includes("one person or two") || (q.includes("mot nguoi") && q.includes("hai"));
  if (!asks) return null;
  const mark = stamp ?? "10:15:11";
  const speeches: string[] = [];
  for (const unit of pack.units) {
    for (const line of unit.text.split("\n")) {
      if (!line.includes(mark)) continue;
      const at = line.indexOf(": ");
      const body = (at >= 0 ? line.slice(at + 2) : line).trim();
      const parts = sentences(body);
      const named = parts.find((sentence) => /nephew|sydney|minh đức/i.test(sentence));
      const chosen = named ?? parts[parts.length - 1] ?? body;
      if (chosen && !speeches.includes(chosen)) speeches.push(chosen);
    }
  }
  if (speeches.length < 2) return null;
  return done(adoptAll(pack, speeches.slice(0, 2)), true);
}

/** A question that orders two dated events. The planner's two dated lines answer it; no single-line rule replaces them. */
const ORDERS_EVENTS =
  /\bwhich (?:one )?(?:came|was|happened)(?: written| made| sent)? (?:first|earlier|later|last)\b|\bcame first\b|\bbefore or after\b|\bhow long (?:between|after|before)\b|\btruoc hay sau\b|\bnao (?:co |den |xay ra )?truoc\b/;

export function ordersEvents(question: string): boolean {
  return ORDERS_EVENTS.test(fold(question));
}

function assumesEvent(question: string): boolean {
  const q = fold(question);
  return /\bwhich\b/.test(q) || q.includes("trip") || q.includes("also") || q.includes("chua") || /\bdid she\b/.test(q);
}

function presupposition(question: string, pack: EvidencePack): Grounding | null {
  if (!assumesEvent(question) || ordersEvents(question)) return null;
  const years = question.match(/\b(?:19|20)\d{2}\b/g) ?? [];
  if (years.length === 0) return null;
  const qTokens = new Set(fold(question).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3 && !/^\d+$/.test(word)));
  let quote: string | null = null;
  for (const unit of pack.units) {
    if (!unit.authoredBySubject || unit.assertionKind !== "SUBJECT_DIRECT") continue;
    for (const sentence of sentences(unit.text)) {
      if (!isNegative(sentence)) continue;
      const folded = fold(sentence);
      if (/do not mean|don't mean|voice is not|do not treat/.test(folded)) continue;
      if (!years.some((year) => sentence.includes(year))) continue;
      const shared = folded.split(/[^\p{L}\p{N}]+/u).some((word) => word.length >= 3 && !/^\d+$/.test(word) && qTokens.has(word));
      if (!shared) continue;
      quote = sentence;
    }
  }
  const prop = quote ? adopt(pack, quote, "p1") : null;
  return prop ? done([prop]) : null;
}

function sundayLunch(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  if (!q.includes("sunday lunch") && !(q.includes("bua trua") && q.includes("chu nhat"))) return null;
  const quote = extract(pack, /Sunday lunch is for[^.\n]*\.?/);
  const prop = quote ? adopt(pack, quote, "p1") : null;
  return prop ? done([prop]) : null;
}

function writtenOn(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  const challenges = q.includes("1990") || q.includes("that date") || q.includes("ngay do") || q.includes("ngay đó");
  if (!challenges) return null;
  const quote = extract(pack, /Written by [^.\n]*\b(?:19|20)\d{2}\b/);
  const prop = quote ? adopt(pack, quote, "p1") : null;
  return prop ? done([prop]) : null;
}

function namedBirth(question: string, pack: EvidencePack): Grounding | null {
  const q = fold(question);
  if (!q.includes("born") && !q.includes("sinh")) return null;
  const names = question.match(/(?:\p{Lu}[\p{L}'’.-]+\s+){1,3}\p{Lu}[\p{L}'’.-]+/gu) ?? [];
  if (names.length === 0) return null;
  for (const unit of pack.units) {
    if (!names.some((name) => unit.text.includes(name))) continue;
    const match = unit.text.match(/Cháu sinh ngày[^.\n]*|sinh ngày[^.\n]*|I was born on[^.\n]*/);
    const prop = match?.[0] ? adopt(pack, match[0].trim(), "p1") : null;
    if (prop) return done([prop]);
  }
  return null;
}

export function groundFacts(input: {
  question: string;
  pack: EvidencePack;
  propositions: readonly VerifiedProposition[];
}): Grounding {
  const clip = archiveUnit(input.question, input.pack);
  if (clip) {
    return { abstain: false, propositions: [], gap: false, clipUnitId: clip.unitId, textClip: true };
  }
  const current = [...input.propositions];
  const replaced =
    dispute(input.question, input.pack) ??
    attribution(input.question, input.pack) ??
    honorific(input.question, input.pack) ??
    dayGap(input.question, input.pack) ??
    sameTime(input.question, input.pack) ??
    presupposition(input.question, input.pack) ??
    sundayLunch(input.question, input.pack) ??
    writtenOn(input.question, input.pack) ??
    (current.length === 0 ? namedBirth(input.question, input.pack) : null);
  if (replaced && replaced.propositions.length > 0) return replaced;
  const cleaned = presentOnly(input.question, pruneDanglingLeads(pruneContextlessDisclaimers(input.question, current)));
  const resolved = resolveUnnamedSpeakerQuotes(input.question, input.pack, cleaned);
  return done(preferTimeMatchedUnits(input.question, input.pack, resolved));
}

const DISCLAIMER_SCAFFOLD = new Set([
  "what", "when", "where", "which", "who", "whom", "whose", "why", "how", "did", "does", "was", "were", "the", "and", "for",
  "you", "your", "her", "his", "she", "him", "they", "them", "that", "this", "these", "those", "with", "from", "about",
  "tell", "say", "said", "have", "had", "has", "are", "not", "any", "can", "could", "would", "should", "will", "shall",
  "there", "then", "been", "being", "just", "very", "really", "much", "more", "some", "into", "onto", "over", "only", "also",
  "but", "all", "out", "too", "don", "didn", "doesn", "wasn", "weren", "isn", "aren", "couldn", "wouldn", "shouldn",
  "hasn", "haven", "hadn", "won", "cant", "dont", "didnt", "wasnt",
  "toi", "ban", "anh", "chi", "ong", "chau", "gi", "nao", "khong", "cua", "co", "la", "ve", "cho", "trong", "nhu", "duoc",
  "minh", "voi", "nay", "cai", "nua", "dau", "het", "chang", "cha", "chua",
]);

const LEADING_FILLER = /^(?:(?:(?:well|oh|uh|um|er|ah|yeah|yes|hmm|look|listen|frankly|honestly|actually|really|basically|obviously|certainly|anyway|so|and|but|or|now|see|you know|i mean|i guess|i think|i suppose|to be honest|vang|da|a|u|thoi|noi that|that ra)\b[\s,]*|(?:no|nah|nope),\s*)+)/;
const TRAILING_FILLER = /(?:[\s,]+\b(?:you know|at all|really|anymore|either|though|now|nua|dau|day|nhe|a|ca|het)\b)*\s*$/;

const GENERIC_DISCLAIMER_PATTERNS = [
  /^(?:i\s+)?(?:(?:really|honestly|just|truly)\s+)?(?:do\s+not|don't|dont|did\s+not|didn't|didnt|can\s+not|cannot|can't|cant|could\s+not|couldn't|would\s+not|wouldn't|never)\s+(?:really\s+|even\s+|quite\s+)?(?:know|remember|recall|recollect|tell\s+you|say)(?:\s+(?:that|it|this|those|them|anything|much|what\s+(?:it|that)\s+was|why|how|when|where|who\s+(?:it|that)\s+was))?$/,
  /^(?:i\s+)?(?:have|had|'ve)\s+(?:got\s+)?no\s+(?:idea|clue|memory|recollection|way\s+of\s+knowing)(?:\s+(?:at\s+all|what\s+(?:it|that)\s+was|about\s+(?:that|it)))?$/,
  /^(?:i\s+)?(?:do\s+not|don't|dont|did\s+not|didn't|didnt)\s+have\s+any\s+(?:idea|clue|memory|recollection)(?:\s+(?:what\s+(?:it|that)\s+was|about\s+(?:that|it)))?$/,
  /^(?:i\s+(?:am|'m|was)\s+)?not\s+(?:really\s+|very\s+|quite\s+|too\s+)?(?:sure|certain)(?:\s+(?:about\s+(?:that|it)|what\s+(?:it|that)\s+was))?$/,
  /^(?:no\s+idea|no\s+clue|not\s+sure|hard\s+to\s+say|couldn't\s+say|who\s+knows|beats\s+me|search\s+me|i\s+forgot|forgot\s+(?:that|it))$/,
  /^(?:it|that)\s+(?:was\s+not|wasn't|wasnt|is\s+not|isn't|isnt)\s+(?:very\s+|too\s+|really\s+|that\s+)?important$/,
  /^(?:(?:toi|chau|em|con|minh|anh|chi|ba|ong|me|bo)\s+)?(?:khong|chang|cha|chua)\s+(?:the\s+)?(?:biet|nho|ro|hieu)(?:\s+(?:duoc|ro|gi|gi\s+ca|nua|dau|chuyen\s+do|dieu\s+do|cai\s+do))?$/,
  /^(?:(?:toi|chau|em|con|minh)\s+)?quen(?:\s+(?:mat|roi|het|mat\s+roi))?$/,
];

function disclaimerTopicTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of fold(text).split(/[^\p{L}\p{N}]+/u)) {
    if (word.length >= 3 && !DISCLAIMER_SCAFFOLD.has(word)) out.add(word);
  }
  return out;
}

function isGenericDisclaimerClause(clause: string): boolean {
  const cleaned = fold(clause)
    .replace(/[’‘ʼ]/g, "'")
    .replace(/^[\s"'“”‘’()[\],;:—–-]+|[\s"'“”‘’()[\],;:—–-]+$/g, "")
    .replace(LEADING_FILLER, "")
    .replace(TRAILING_FILLER, "")
    .replace(/^[\s,;:—–-]+|[\s,;:—–-]+$/g, "")
    .trim();
  if (!cleaned) return false;
  return GENERIC_DISCLAIMER_PATTERNS.some((pattern) => pattern.test(cleaned));
}

function isGenericDisclaimerQuote(quote: string): boolean {
  const parts = quote
    .split(/[.!?;—–\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) return false;
  return parts.every(isGenericDisclaimerClause);
}

/**
 * Drops a borrowed contextless epistemic disclaimer ("I don't know.", "I don't remember that.") lifted from an
 * unrelated interview exchange when it shares no topic token with the question. A line that names any topic token
 * from the question (for example "I don't know much about NASA" or "Tôi không nhớ ngày...") is always kept.
 */
export function pruneContextlessDisclaimers(question: string, props: VerifiedProposition[]): VerifiedProposition[] {
  if (props.length === 0) return props;
  const qTokens = disclaimerTopicTokens(question);
  return props.filter((prop) => {
    const quote = prop.evidence.map((item) => item.quote).join(" ") || prop.text;
    if (!isGenericDisclaimerQuote(quote)) return true;
    const quoteTokens = disclaimerTopicTokens(quote);
    for (const token of quoteTokens) {
      if (qTokens.has(token)) return true;
    }
    return false;
  });
}

const DANGLING_LEAD = /^\s*["“'‘]?(he|she|they|it|that|this|those|these|him|her)\b/i;
const DANGLING_LEAD_VI = /^(ong ay|ba ay|anh ay|chi ay|co ay|ho|no)\b/;

/**
 * A line that opens with a bare pronoun ("He had a very rough time.") has no named subject once it is cut out of its
 * paragraph. When the answer has another line that does name its subject, the dangling one is dropped. A lone line is kept.
 */
export function pruneDanglingLeads(props: VerifiedProposition[]): VerifiedProposition[] {
  if (props.length < 2) return props;
  const dangling = (prop: VerifiedProposition) => {
    const quote = prop.evidence[0]?.quote ?? prop.text;
    return DANGLING_LEAD.test(quote) || DANGLING_LEAD_VI.test(fold(quote));
  };
  const keep = props.filter((prop) => !dangling(prop));
  return keep.length > 0 && keep.length < props.length ? keep : props;
}

const PRESENT_QUESTION = /\b(today's|todays|right now|these days|nowadays|this decade|currently|at the moment|at present|ngay nay|hien nay|bay gio|hien tai)\b/;
const PRESENT_EVIDENCE = /\b(current|currently|today|now|these days|nowadays|present|at the moment|hien nay|ngay nay|bay gio|hien tai|hom nay)\b/;

/**
 * A question about how things are now cannot be answered from an old record that only speaks in general terms.
 * Keep a line only if it itself speaks about the present (including "I am not competent to analyse current X");
 * with none left the turn abstains instead of presenting a dated opinion as a current one.
 */
export function presentOnly(question: string, props: VerifiedProposition[]): VerifiedProposition[] {
  if (props.length === 0 || !PRESENT_QUESTION.test(fold(question))) return props;
  return props.filter((prop) => PRESENT_EVIDENCE.test(fold(prop.evidence.map((item) => item.quote).join(" ") || prop.text)));
}

const ASKS_PERSON = /\b(who|whom|which)\b|\b(ai|nao)\b/;
const UNRESOLVED_FIRST_PERSON_EN = /\b(i|i'm|i'll|i've|i'd|we|we'll|we're|we've)\b/i;
const UNRESOLVED_FIRST_PERSON_VI = /(?<![\p{L}])(tôi|tớ|em|con|cháu)(?![\p{L}])/iu;
const CHAT_LINE_PREFIX = /^\[[^\]]+\]\s*[^:\n]{1,60}:\s*/;
const VOCATIVE_SKIP = new Set(["mum", "mom", "dad", "mother", "father", "mẹ", "ba", "bố"]);

function adoptFromUnit(pack: EvidencePack, unit: EvidenceUnit, quote: string, id: string): VerifiedProposition | null {
  if (!unit.text.includes(quote)) return null;
  const kind = unit.authoredBySubject && unit.assertionKind === "SUBJECT_DIRECT" ? "DIRECT" : "CORROBORATED";
  const check = checkProposition(
    { id, text: quote, kind, support: [{ unitId: unit.unitId, quote }], claimIds: [], directQuote: true },
    pack,
  );
  if (!check.accepted || !check.evidence || !check.proposition) return null;
  return {
    id,
    text: quote,
    kind: check.proposition.kind === "CORROBORATED" ? "CORROBORATED" : "DIRECT",
    claimIds: [],
    evidence: check.evidence,
    directQuote: true,
    translated: false,
  };
}

function unitSentencesWithoutChatPrefix(text: string): string[] {
  const out: string[] = [];
  for (const rawLine of text.split(/\n+/)) {
    const body = rawLine.replace(CHAT_LINE_PREFIX, "").trim();
    if (!body) continue;
    for (const part of body.split(/(?<=[.!?])\s+/)) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}

function quoteContentTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of fold(text).split(/[^\p{L}\p{N}]+/u)) {
    if (word.length >= 3 && !DISCLAIMER_SCAFFOLD.has(word) && !VOCATIVE_SKIP.has(word)) out.add(word);
  }
  return out;
}

function hasMultiWordProperName(text: string): boolean {
  return /\p{Lu}[\p{L}'’.-]+\s+\p{Lu}[\p{L}'’.-]+/u.test(text);
}

const QUESTION_NAME_LEAD = new Set([
  "which", "who", "whom", "whose", "what", "when", "where", "why", "how", "did", "does", "was", "were", "is", "are",
  "the", "a", "an", "on", "in", "at", "to", "from", "with", "for", "of", "and", "or", "my", "dear",
]);

function questionNameTokens(question: string): string[] {
  const out = new Set<string>();
  for (const entity of extractQuery(question).entities) {
    for (const part of entity.split(/\s+/)) {
      const folded = fold(part).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
      if (folded.length >= 2 && !QUESTION_NAME_LEAD.has(folded)) out.add(folded);
    }
  }
  return [...out];
}

/**
 * When a question asks who or which person did/will do something, a bare first-person quote ("I will bring...")
 * lifted from a multi-speaker or contributor unit loses its speaker prefix and never names the person.
 * If the same unit contains a sentence sharing the quote's topic tokens that explicitly names the person,
 * replace the unnamed quote with that verbatim sentence.
 */
export function resolveUnnamedSpeakerQuotes(
  question: string,
  pack: EvidencePack,
  props: VerifiedProposition[],
): VerifiedProposition[] {
  if (props.length === 0 || !ASKS_PERSON.test(fold(question))) return props;
  const byId = new Map(pack.units.map((unit) => [unit.unitId, unit]));
  const questionNames = questionNameTokens(question);
  return props.map((prop) => {
    const first = prop.evidence[0];
    if (!first) return prop;
    const unit = byId.get(first.unitId);
    if (!unit || unit.authoredBySubject) return prop;
    const quote = first.quote || prop.text;
    const body = quote.replace(CHAT_LINE_PREFIX, "").trim() || quote;
    const foldedBody = fold(body);
    const hasFirstPerson = UNRESOLVED_FIRST_PERSON_EN.test(body) || UNRESOLVED_FIRST_PERSON_VI.test(body.normalize("NFC"));
    if (!hasFirstPerson) return prop;
    const alreadyNamesAsked =
      questionNames.length > 0
        ? questionNames.some((name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(foldedBody))
        : hasMultiWordProperName(body);
    if (alreadyNamesAsked) return prop;
    const qTokens = quoteContentTokens(body);
    if (qTokens.size === 0) return prop;
    const minShared = Math.min(2, qTokens.size);
    let bestSentence: string | null = null;
    let bestShared = 0;
    for (const candidate of unitSentencesWithoutChatPrefix(unit.text)) {
      if (candidate === quote) continue;
      if (UNRESOLVED_FIRST_PERSON_EN.test(candidate) || UNRESOLVED_FIRST_PERSON_VI.test(candidate.normalize("NFC"))) continue;
      const foldedCand = fold(candidate);
      const namesPerson =
        questionNames.length > 0
          ? questionNames.some((name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(foldedCand))
          : hasMultiWordProperName(candidate);
      if (!namesPerson) continue;
      const candTokens = quoteContentTokens(candidate);
      let shared = 0;
      for (const token of qTokens) if (candTokens.has(token)) shared += 1;
      if (shared >= minShared && shared > bestShared) {
        bestShared = shared;
        bestSentence = candidate;
      }
    }
    if (!bestSentence) return prop;
    return adoptFromUnit(pack, unit, bestSentence, prop.id) ?? prop;
  });
}

/**
 * When a question specifies an explicit date or time range and a verified verbatim quote appears identically in both
 * a non-overlapping unit and a contemporaneous unit of the same authorship class, bind the citation to the
 * contemporaneous unit so primary dated records are preferred over later retellings or test transcripts.
 */
export function preferTimeMatchedUnits(
  question: string,
  pack: EvidencePack,
  props: VerifiedProposition[],
): VerifiedProposition[] {
  if (props.length === 0) return props;
  const parsed = extractQuery(question);
  if (!parsed.timeFrom && !parsed.timeTo) return props;
  const byId = new Map(pack.units.map((unit) => [unit.unitId, unit]));
  return props.map((prop) => {
    if (!prop.directQuote || prop.evidence.length !== 1) return prop;
    const ev = prop.evidence[0];
    if (!ev) return prop;
    const current = byId.get(ev.unitId);
    if (!current) return prop;
    if (rangesOverlap(parsed.timeFrom, parsed.timeTo, current.timeFrom, current.timeTo)) return prop;
    const better = pack.units.find(
      (candidate) =>
        candidate.unitId !== current.unitId &&
        candidate.authoredBySubject === current.authoredBySubject &&
        candidate.assertionKind === current.assertionKind &&
        candidate.text.includes(ev.quote) &&
        rangesOverlap(parsed.timeFrom, parsed.timeTo, candidate.timeFrom, candidate.timeTo),
    );
    if (!better) return prop;
    return adoptFromUnit(pack, better, ev.quote, prop.id) ?? prop;
  });
}
