/**
 * Cheap verifier. Order is fixed. A later check cannot save an earlier failure.
 * Entailment runs only for paraphrases that passed the code checks.
 */
import { completeTask, type Router } from "@posthumous/router";
import { EntailmentOutputSchema, PropositionSchema, type AnswerPlan, type EvidencePack, type EvidenceUnit, type Proposition, type PropositionCheck, type VerifiedProposition } from "./types";
import { ENTAILMENT_JSON_SCHEMA, ENTAILMENT_PROMPT, entailmentUserText } from "./prompts";
import { displayQuote, speakerLabelLength, feelingPhrases, fold, isNegative, monthWords, numbersIn, properNames, words } from "./text";
import { isTranslatedProposition } from "./language";
import { readModelJson } from "./model-json";
import { withDeadline } from "./deadline";

const VOICE_PROPOSITIONS = 4;
const WORD_BUDGET = 70;

export type VerifyOptions = {
  highRisk?: boolean;
  /** Style-profile ids are not biographical evidence, even if a caller packs them. */
  styleUnitIds?: ReadonlySet<string>;
  signal?: AbortSignal;
  deadlineMs?: number;
};

export type VerifyResult = {
  propositions: VerifiedProposition[];
  checks: PropositionCheck[];
  needsRepair: boolean;
};

type SupportSpan = {
  unit: EvidenceUnit;
  quote: string;
  charStart: number;
  charEnd: number;
};

function fail(id: string, code: string, extra?: Partial<PropositionCheck>): PropositionCheck {
  return { id, accepted: false, failures: [code], needsEntailment: false, ...extra };
}

function supportText(spans: SupportSpan[], pack: EvidencePack, claimIds: string[], unit: EvidenceUnit | undefined): string {
  const claims = pack.claims.filter((claim) => claimIds.includes(claim.claimId)).map((claim) => claim.statement);
  const meta = [unit?.contributorRelation, unit?.sourceTitle, unit?.sourceDateText].filter(Boolean);
  return [...spans.map((span) => span.quote), ...claims, ...meta].join("\n");
}

function tokensMissing(proposition: string, allowed: string): string[] {
  const allowedFold = fold(allowed);
  const missing: string[] = [];
  for (const number of numbersIn(proposition)) {
    if (!allowed.includes(number)) missing.push(number);
  }
  for (const month of monthWords(proposition)) {
    if (!allowedFold.includes(month)) missing.push(month);
  }
  for (const name of properNames(proposition)) {
    if (!allowedFold.includes(fold(name))) missing.push(name);
  }
  return missing;
}

type MatchForm = { key: string; starts: number[]; ends: number[] };

const DASHES = /[—–‒―−-]/u;
const SINGLE_QUOTES = /[’‘ʼ]/u;
const DOUBLE_QUOTES = /[“”„]/u;

/**
 * A comparison form of a text. Only typography differs between a model's copy and a transcript: whitespace runs,
 * curly or straight quotes, em or en dashes (with or without spaces around them), and the ellipsis character.
 * Letters, digits and punctuation stay as written. Each character of the form maps back to its span in the source,
 * so a match always returns the source's own characters.
 */
function matchForm(input: string): MatchForm {
  let key = "";
  const starts: number[] = [];
  const ends: number[] = [];
  const push = (ch: string, start: number, end: number) => {
    key += ch;
    starts.push(start);
    ends.push(end);
  };
  const dropTrailingSpace = () => {
    if (key.endsWith(" ")) {
      key = key.slice(0, -1);
      starts.pop();
      ends.pop();
    }
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (/\s/u.test(ch)) {
      let end = i + 1;
      while (end < input.length && /\s/u.test(input[end]!)) end += 1;
      // A space after a dash and at the start of the text is not part of the match.
      if (key.length > 0 && !key.endsWith(" ") && !key.endsWith("-")) push(" ", i, end);
      i = end - 1;
    } else if (DASHES.test(ch)) {
      dropTrailingSpace();
      if (!key.endsWith("-")) push("-", i, i + 1);
    } else if (SINGLE_QUOTES.test(ch)) {
      push("'", i, i + 1);
    } else if (DOUBLE_QUOTES.test(ch)) {
      push('"', i, i + 1);
    } else if (ch === "…") {
      push(".", i, i + 1);
      push(".", i, i + 1);
      push(".", i, i + 1);
    } else {
      push(ch, i, i + 1);
    }
  }
  dropTrailingSpace();
  return { key, starts, ends };
}

/** True when two texts read the same once typography (and an optional sentence-initial case fold) is set aside. Speaker labels are ignored. */
export function sameWords(a: string, b: string): boolean {
  const left = matchForm(displayQuote(a)).key;
  const right = matchForm(displayQuote(b)).key;
  if (left.length === 0 || left.length !== right.length) return false;
  if (left === right) return true;
  return left.slice(1) === right.slice(1) && left[0]!.toLowerCase() === right[0]!.toLowerCase();
}

const UPPERCASE_LETTER_START = /^\p{Lu}/u;

/**
 * Finds a model quote in a unit. An exact match wins. Otherwise typography and whitespace may differ, because
 * transcripts are hard-wrapped and carry curly quotes and em-dashes that a copy often writes as straight quotes or
 * hyphens. When a spoken false-start precedes a clause (e.g. "I—my family..."), capitalising the first letter of
 * the resumed sentence also resolves to the source's own verbatim span. Words and their order stay exact.
 */
export function locateQuote(text: string, quote: string): { start: number; text: string } | null {
  const exact = text.indexOf(quote);
  if (exact >= 0) return { start: exact, text: quote };
  const trimmed = quote.trim();
  if (!trimmed) return null;
  const at = text.indexOf(trimmed);
  if (at >= 0) return { start: at, text: trimmed };
  const needle = matchForm(trimmed).key;
  if (!needle) return null;
  const source = matchForm(text);
  const hit = source.key.indexOf(needle);
  if (hit >= 0) {
    const start = source.starts[hit]!;
    const end = source.ends[hit + needle.length - 1]!;
    return { start, text: text.slice(start, end) };
  }
  if (UPPERCASE_LETTER_START.test(needle)) {
    const lowered = needle[0]!.toLowerCase() + needle.slice(1);
    let from = 0;
    while (from < source.key.length) {
      const idx = source.key.indexOf(lowered, from);
      if (idx < 0) break;
      const start = source.starts[idx]!;
      const end = source.ends[idx + lowered.length - 1]!;
      if (!isQuoteFragment(text, start, text.slice(start, end))) {
        return { start, text: text.slice(start, end) };
      }
      from = idx + 1;
    }
  }
  return null;
}

function firstPerson(text: string): boolean {
  if (/\b(i|i'm|i've|i'll|i'd|me|my|mine|toi)\b/.test(fold(text))) return true;
  // "mình" is a pronoun. The name Minh is a different word and must not count.
  return /(^|[^\p{L}])mình([^\p{L}]|$)/iu.test(text);
}

function classMismatch(kind: Proposition["kind"], spans: SupportSpan[]): boolean {
  if (kind !== "DIRECT") {
    return spans.some((span) => span.unit.assertionKind === "INFERRED");
  }
  return spans.some((span) => !span.unit.authoredBySubject || span.unit.assertionKind !== "SUBJECT_DIRECT");
}

const LOWERCASE_LETTER_START = /^\p{Ll}/u;
const QUOTE_BOUNDARY_BEFORE = /[.!?…:\n"“'‘(\[{]/;
const FALSE_START_DASH = /[—–]/;
const FALSE_START_PREFIX = /^(?:[\p{L}'’]+(?:\s+[\p{L}'’]+){0,2})$/u;
const ABBREVIATION = /\b(?:Mr|Mrs|Ms|Dr|Gen|Col|Lt|Capt|Sgt|Maj|Adm|Jr|Sr|St|No|Prof|Gov|Sen|Rep|Rev|Inc|Ltd|Co|Corp|vs|etc|e\.g|i\.e|U\.S|U\.S\.A|a\.m|p\.m|[A-Z])\.$/i;

/**
 * True when an em/en-dash at `dashIndex` ends a brief spoken false-start right after a sentence or turn boundary
 * (for example "BORMAN: I—my family..." or "And I—last thing..."), rather than a mid-clause aside.
 */
function isFalseStartDash(unitText: string, dashIndex: number): boolean {
  if (!FALSE_START_DASH.test(unitText[dashIndex] ?? "")) return false;
  let boundary = dashIndex - 1;
  while (boundary >= 0 && !QUOTE_BOUNDARY_BEFORE.test(unitText[boundary]!)) boundary -= 1;
  const prefix = unitText.slice(boundary + 1, dashIndex).trim();
  return prefix.length > 0 && prefix.length <= 24 && FALSE_START_PREFIX.test(prefix);
}

/**
 * Rejects mid-sentence lowercase fragments such as "going around 10 times" cut out of a longer sentence.
 * A lowercase start is still allowed at unit start, after a line break, speaker colon, opening quote/bracket,
 * sentence-ending punctuation, or a brief spoken false-start dash (e.g. "I—my family...").
 */
function isQuoteFragment(unitText: string, charStart: number, quote: string): boolean {
  if (charStart <= 0) return false;
  const trimmed = quote.trimStart();
  if (!LOWERCASE_LETTER_START.test(trimmed)) return false;
  let i = charStart - 1;
  while (i >= 0 && (unitText[i] === " " || unitText[i] === "\t" || unitText[i] === "\r")) i -= 1;
  if (i < 0) return false;
  if (QUOTE_BOUNDARY_BEFORE.test(unitText[i]!)) return false;
  if (isFalseStartDash(unitText, i)) return false;
  return true;
}

/** Counts terminal sentences in a quote while ignoring abbreviations, middle initials and ellipses. */
function terminalSentenceCount(text: string): number {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return 0;
  const norm = cleaned.replace(/\.{2,}/g, "…");
  let count = 0;
  const re = /([.!?])["”'’)\]]*(?=\s|$)/g;
  for (const match of norm.matchAll(re)) {
    const idx = match.index ?? 0;
    if (match[1] === ".") {
      const before = norm.slice(Math.max(0, idx - 12), idx + 1);
      if (ABBREVIATION.test(before)) continue;
    }
    count += 1;
  }
  const withoutClosing = norm.replace(/["”'’)\]]+$/u, "");
  if (count === 0) return 1;
  if (!/[.!?…]$/.test(withoutClosing)) count += 1;
  return count;
}

/** Allows short 2-3 sentence exclamations ("Oh I was very happy. Very pleased."), blocks long multi-sentence dumps. */
function isMultiSentenceQuote(quote: string): boolean {
  return terminalSentenceCount(quote) > 2 && words(quote).length > 25;
}

function negationFlip(proposition: string, spans: SupportSpan[], pack: EvidencePack, claimIds: string[]): boolean {
  const propNeg = isNegative(proposition);
  if (spans.some((span) => isNegative(span.quote) !== propNeg)) return true;
  const claims = pack.claims.filter((claim) => claimIds.includes(claim.claimId));
  if (claims.some((claim) => claim.polarity === "NEGATIVE") && !propNeg) return true;
  if (claims.some((claim) => claim.polarity === "POSITIVE") && propNeg && spans.every((span) => !isNegative(span.quote))) return true;
  return false;
}

/**
 * Steps 1–6, plus the deterministic token check that runs before entailment.
 * Stops at the first failure.
 */
export function checkProposition(input: unknown, pack: EvidencePack, options: VerifyOptions = {}): PropositionCheck & { evidence?: VerifiedProposition["evidence"]; proposition?: Proposition & { translated?: boolean } } {
  const parsed = PropositionSchema.safeParse(input);
  if (!parsed.success) return fail("?", "SCHEMA");
  let prop = parsed.data;
  if (prop.kind === "UNKNOWN") return { id: prop.id, accepted: false, failures: [], needsEntailment: false, gap: true };

  if (prop.support.length === 0) return fail(prop.id, "EMPTY_SUPPORT");
  const byId = new Map(pack.units.map((unit) => [unit.unitId, unit]));
  const spans: SupportSpan[] = [];
  for (const support of prop.support) {
    const unit = byId.get(support.unitId);
    if (!unit) return fail(prop.id, "UNIT_NOT_IN_PACK");
    const quote = support.quote;
    const found = locateQuote(unit.text, quote);
    if (!found) return fail(prop.id, "QUOTE_NOT_IN_TEXT");
    // The offsets keep the source span; the quote is what the listener sees and hears.
    // The span starts at the first word the listener sees, so it never includes a speaker label that the quote drops.
    const lead = speakerLabelLength(found.text);
    spans.push({ unit, quote: displayQuote(found.text), charStart: found.start + lead, charEnd: found.start + found.text.length });
  }
  // A copy that differs from the source only in typography is the source's own sentence. Use the source's text, so
  // the proposition is an exact quote and needs no paraphrase check.
  if (spans.length === 1 && sameWords(prop.text, spans[0]!.quote)) prop = { ...prop, text: spans[0]!.quote };

  if (spans.some((span) => options.styleUnitIds?.has(span.unit.unitId) || options.styleUnitIds?.has(span.unit.segmentId))) {
    return fail(prop.id, "STYLE_NOT_EVIDENCE");
  }
  if (classMismatch(prop.kind, spans)) return fail(prop.id, "CLASS_SOURCE_MISMATCH");
  if (spans.some((span) => (prop.directQuote || sameWords(prop.text, span.quote)) && isQuoteFragment(span.unit.text, span.charStart, span.quote))) {
    return fail(prop.id, "QUOTE_FRAGMENT");
  }
  if (spans.some((span) => isMultiSentenceQuote(span.quote))) {
    return fail(prop.id, "MULTI_SENTENCE");
  }
  if (negationFlip(prop.text, spans, pack, prop.claimIds)) return fail(prop.id, "NEGATION_FLIP");

  const highRisk = options.highRisk || pack.claims.some((claim) => prop.claimIds.includes(claim.claimId) && claim.sensitivity === "HIGH_RISK");
  if (highRisk && firstPerson(prop.text)) return fail(prop.id, "HIGH_RISK_FIRST_PERSON");
  if (notOwnMemory(prop, spans)) return fail(prop.id, "NOT_OWN_MEMORY");

  const quotes = spans.map((span) => span.quote);
  const translated = isTranslatedProposition(prop.text, quotes);
  const wide = spans.map((span) => supportText([span], pack, prop.claimIds, span.unit)).join("\n");
  // A DIRECT line may use only the quoted words. A claim date or a title is not a quote.
  const allowed = prop.kind === "DIRECT" ? quotes.join("\n") : wide;
  if (translated) {
    const strayNumber = numbersIn(prop.text).find((number) => !allowed.includes(number));
    if (strayNumber) return fail(prop.id, `UNSUPPORTED_TOKEN:${strayNumber}`);
    const strayName = properNames(prop.text).find((name) => !fold(allowed).includes(fold(name)));
    if (strayName) return fail(prop.id, `UNSUPPORTED_TOKEN:${strayName}`);
  } else {
    const missing = tokensMissing(prop.text, allowed);
    if (missing.length > 0) return fail(prop.id, `UNSUPPORTED_TOKEN:${missing.join(",")}`);
    const feelings = feelingPhrases(prop.text).filter((phrase) => !fold(allowed).includes(phrase));
    if (feelings.length > 0) return fail(prop.id, "NEW_FEELING");
    if (deniedBySource(prop.text, spans)) return fail(prop.id, "DENIED_IN_SOURCE");
  }

  const evidence = spans.map((span) => ({
    unitId: span.unit.unitId,
    segmentId: span.unit.segmentId,
    assetId: span.unit.assetId,
    version: span.unit.segmentVersion,
    charStart: span.charStart,
    charEnd: span.charEnd,
    quote: span.quote,
  }));
  const exact = isExactQuote(prop, spans);
  return { id: prop.id, accepted: true, failures: [], needsEntailment: !exact || translated, evidence, proposition: { ...prop, translated } };
}

const TOKEN_STOP = new Set([
  "that", "this", "with", "from", "have", "they", "them", "your", "were", "been", "into", "about", "their",
  "the", "and", "was", "not", "for", "her", "his", "she", "you", "are", "but",
]);

function contentTokens(input: string): string[] {
  return (fold(input).match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length >= 3 && !TOKEN_STOP.has(word));
}

function notOwnMemory(prop: Proposition, spans: SupportSpan[]): boolean {
  if (prop.kind === "DIRECT" || !firstPerson(prop.text) || isExactQuote(prop, spans)) return false;
  return spans.some((span) => !span.unit.authoredBySubject || span.unit.assertionKind === "THIRD_PARTY");
}

function deniedBySource(proposition: string, spans: SupportSpan[]): boolean {
  if (isNegative(proposition)) return false;
  const denial = /do not mean|don't mean|voice is not mine|that voice is not|do not treat this date/;
  // An exact report of what someone wrote is not the literal reading the denial rejects.
  for (const span of spans) {
    for (const sentence of span.unit.text.split(/(?<=[.!?])\s+|\n+/)) {
      if (!denial.test(fold(sentence)) && sameWords(sentence, proposition)) return false;
    }
  }
  const propTokens = new Set(contentTokens(proposition));
  for (const span of spans) {
    for (const sentence of span.unit.text.split(/(?<=[.!?])\s+|\n+/)) {
      const folded = fold(sentence);
      if (!denial.test(folded)) continue;
      let shared = 0;
      for (const token of contentTokens(sentence)) if (propTokens.has(token)) shared += 1;
      if (shared >= 2) return true;
    }
  }
  return false;
}

function isExactQuote(prop: Proposition, spans: SupportSpan[]): boolean {
  if (isTranslatedProposition(prop.text, spans.map((span) => span.quote))) return false;
  const text = prop.text.trim();
  return spans.some((span) => {
    const quote = span.quote.trim();
    if (quote === text) return true;
    if (!prop.directQuote || !text.includes(quote)) return false;
    const extra = words(text).length - words(quote).length;
    return extra <= 4 && quote.length / text.length >= 0.7;
  });
}

export function verifyPlan(plan: AnswerPlan, pack: EvidencePack, options: VerifyOptions = {}): VerifyResult {
  const checks: PropositionCheck[] = [];
  const accepted: VerifiedProposition[] = [];
  for (const raw of plan.propositions) {
    const check = checkProposition(raw, pack, options);
    if (check.gap) {
      checks.push(check);
      continue;
    }
    if (!check.accepted || !check.proposition || !check.evidence) {
      checks.push(check);
      continue;
    }
    if (accepted.length >= VOICE_PROPOSITIONS) {
      checks.push(fail(check.id, "TOO_MANY"));
      continue;
    }
    const nextWords = words(check.proposition.text).length;
    const used = accepted.reduce((sum, item) => sum + words(item.text).length, 0);
    if (accepted.length > 0 && used + nextWords > WORD_BUDGET) {
      checks.push(fail(check.id, "TOO_LONG"));
      continue;
    }
    accepted.push({
      id: check.proposition.id,
      text: check.proposition.text,
      kind: check.proposition.kind === "CORROBORATED" ? "CORROBORATED" : "DIRECT",
      claimIds: check.proposition.claimIds,
      evidence: check.evidence,
      directQuote: check.proposition.translated !== true && (!check.needsEntailment || check.proposition.directQuote),
      translated: check.proposition.translated === true,
    });
    checks.push({ id: check.id, accepted: true, failures: [], needsEntailment: check.needsEntailment });
  }
  const needsRepair =
    checks.some((check) => !check.accepted && !check.gap && check.failures.some((code) => code !== "TOO_MANY" && code !== "TOO_LONG")) ||
    (accepted.length > 0 && checks.some((check) => check.failures.includes("TOO_LONG")));
  return { propositions: accepted, checks, needsRepair };
}

export function applyEntailment(verified: VerifiedProposition[], checks: PropositionCheck[], entailedIds: ReadonlySet<string> | null): { propositions: VerifiedProposition[]; checks: PropositionCheck[] } {
  const restored = new Map<string, VerifiedProposition>();
  const nextChecks = checks.map((check) => {
    if (!check.needsEntailment || !check.accepted) return check;
    if (entailedIds?.has(check.id)) return { ...check, needsEntailment: false };
    const item = verified.find((prop) => prop.id === check.id);
    const quote = item?.evidence[0]?.quote;
    if (item?.translated && quote) {
      restored.set(item.id, { ...item, text: quote, translated: false, directQuote: true });
      return { ...check, accepted: true, failures: [], needsEntailment: false };
    }
    return { id: check.id, accepted: false, failures: [entailedIds ? "ENTAILMENT" : "ENTAILMENT_UNAVAILABLE"], needsEntailment: false };
  });
  const dropped = new Set(nextChecks.filter((check) => !check.accepted).map((check) => check.id));
  const propositions = verified.filter((item) => !dropped.has(item.id)).map((item) => restored.get(item.id) ?? item);
  return { propositions, checks: nextChecks };
}

export async function entailParaphrases(
  router: Router,
  verified: VerifiedProposition[],
  pack: EvidencePack,
  options: { signal?: AbortSignal; deadlineMs?: number } = {},
): Promise<{ entailedIds: Set<string> | null; provider: string | null; model: string | null }> {
  const pending = verified.filter((item) => !isExactVerified(item));
  if (pending.length === 0) return { entailedIds: new Set(), provider: null, model: null };
  const byUnit = new Map(pack.units.map((unit) => [unit.unitId, unit]));
  const deadlineMs = options.deadlineMs ?? 900;
  try {
    const reply = await withDeadline(deadlineMs, options.signal, (signal) => completeTask(router, "claim_verification", {
      messages: [
        { role: "system", content: ENTAILMENT_PROMPT.text },
        {
          role: "user",
          content: entailmentUserText(
            pending.map((item) => ({
              id: item.id,
              text: item.text,
              quotes: item.evidence.map((evidence) => ({
                quote: evidence.quote,
                authoredBySubject: byUnit.get(evidence.unitId)?.authoredBySubject ?? false,
              })),
            })),
          ),
        },
      ],
      schema: ENTAILMENT_JSON_SCHEMA,
      schemaName: "entailment",
      maxTokens: 800,
      temperature: 0,
      deadlineMs,
      signal,
    }));
    const parsed = EntailmentOutputSchema.safeParse(readModelJson(reply));
    if (!parsed.success) return { entailedIds: null, provider: reply.provider, model: reply.model };
    const ids = new Set(parsed.data.results.filter((result) => result.entailed).map((result) => result.id));
    return { entailedIds: ids, provider: reply.provider, model: reply.model };
  } catch {
    return { entailedIds: null, provider: null, model: null };
  }
}

function isExactVerified(item: VerifiedProposition): boolean {
  if (item.translated || !item.directQuote) return false;
  const text = item.text.trim();
  return item.evidence.some((evidence) => {
    const quote = evidence.quote.trim();
    if (quote === text) return true;
    if (!text.includes(quote)) return false;
    return words(text).length - words(quote).length <= 4 && quote.length / text.length >= 0.7;
  });
}

export function failureCodes(checks: PropositionCheck[]): Array<{ id: string; failures: string[] }> {
  return checks.filter((check) => check.failures.length > 0).map((check) => ({ id: check.id, failures: check.failures }));
}
