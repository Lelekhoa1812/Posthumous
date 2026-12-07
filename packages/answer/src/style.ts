/**
 * Style stays on the surface. Sentence 1 is a template. Later sentences may use the model
 * when time remains. Drift keeps the template.
 */
import { completeTask, type Router } from "@posthumous/router";
import { renderStyleGuide, type StyleProfile } from "@posthumous/memory";
import { StyledOutputSchema, type Locale, type OutputLine, type StyledLine, type VerifiedProposition } from "./types";
import { STYLE_JSON_SCHEMA, STYLE_PROMPT, styleUserText } from "./prompts";
import { feelingPhrases, fold, isNegative, monthWords, numbersIn, properNames, words } from "./text";
import { readModelJson } from "./model-json";
import { withDeadline } from "./deadline";
import { KIN_ADDRESS_WORDS, bareDeixisQuote, leadingAddressWord, listenerVocative, renderQuote, termAllowedForListener, type FrameSource } from "./frames";
import { planVoice, type VoiceInputLine } from "./voice";
import { quoteCaption } from "./language";
import { capFillers } from "./filler-cap";
import type { PriorTurn } from "./context";

export type LineSource = FrameSource;

export type StyleContext = {
  profile: StyleProfile | null;
  /** Audience id for this listener. Address terms apply only when the profile scope matches, or the profile has no scope. */
  listenerScope: string | null;
  locale: Locale;
  /** Teller, date, and authorship. The server builds the frame. The model does not. */
  sources?: ReadonlyMap<string, LineSource>;
  viewerRelation?: string | null;
  hiddenPhrases?: readonly string[];
  /** True when an earlier answer in this session used a signature phrase. */
  signatureHistory?: readonly boolean[];
  question?: string;
  /** Units that belong to a conflict whose both sides are visible. */
  conflictUnitIds?: ReadonlySet<string>;
  /** Earlier turns in this session; drives 2-turn vocative cooldown & rotation when non-empty. */
  history?: readonly PriorTurn[];
};

const LENGTH_RATIO = 1.5;
const LENGTH_SLACK = 6;

function startsWithAddress(line: string, term: string): boolean {
  const foldedLine = fold(line).trimStart();
  const foldedTerm = fold(term).trim();
  if (!foldedTerm || !foldedLine.startsWith(foldedTerm)) return false;
  const nextChar = foldedLine[foldedTerm.length];
  return nextChar === undefined || /[,!\s.:;]/.test(nextChar);
}

export function addressAllowed(
  profile: StyleProfile | null,
  listenerScope: string | null,
  viewerRelation?: string | null,
  history?: readonly PriorTurn[],
): string | null {
  if (!profile || profile.fidelity === "NONE") return null;
  if (profile.relationshipScope && profile.relationshipScope !== listenerScope) return null;
  const guide = renderStyleGuide(profile, { relationshipScope: listenerScope });
  if (!history || history.length === 0) {
    return listenerVocative(guide.addressTerms, viewerRelation);
  }
  const valid = guide.addressTerms
    .map((term) => term.trim())
    .filter((term) => term.length > 0 && termAllowedForListener(term, viewerRelation));
  if (valid.length === 0) return null;
  // 2-turn cooldown: if either of the last 2 turns opened with a listener vocative, skip this turn.
  const recentLines = history.slice(-2).flatMap((turn) => turn.answer);
  if (recentLines.some((line) => valid.some((term) => startsWithAddress(line, term)))) {
    return null;
  }
  // Rotate across valid terms on eligible follow-up turns so multi-turn replies stay natural.
  return valid[history.length % valid.length] ?? null;
}

function fillerAllowed(profile: StyleProfile | null): string | null {
  if (!profile || profile.fidelity === "NONE") return null;
  const filler = profile.fillers.find((item) => item.evidenceSegmentIds.length > 0 && words(item.text).length <= 2 && !/\d/.test(item.text));
  return filler?.text.trim() ?? null;
}

/** ADR 0010 §3. One phrase, and only when the guide, the rate, and the session allow it. */
export function signatureAllowed(profile: StyleProfile | null, input: { answerWords: number; history?: readonly boolean[]; hiddenPhrases?: readonly string[] } = { answerWords: 40 }): string | null {
  if (!profile || profile.fidelity === "NONE") return null;
  const recent = (input.history ?? []).slice(-2);
  if (recent.some(Boolean)) return null;
  const guide = renderStyleGuide(profile, { relationshipScope: profile.relationshipScope, hiddenPhrases: input.hiddenPhrases });
  const phrase = guide.signaturePhrases.find((item) => item.text.trim().length > 0 && !/\d/.test(item.text) && properNames(item.text).length === 0);
  if (!phrase) return null;
  const wordsInAnswer = Math.max(1, input.answerWords);
  const thisRate = (1 / wordsInAnswer) * 100;
  if (thisRate > phrase.ratePer100Words * 2) return null;
  return phrase.text.trim();
}

function sourceFor(prop: VerifiedProposition, ctx: StyleContext): FrameSource | null {
  const stored = ctx.sources?.get(prop.evidence[0]?.unitId ?? "");
  if (stored) return stored;
  if (prop.kind === "CORROBORATED") return { relation: null, title: null, sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: false };
  return { relation: null, title: null, sourceDateText: null, timeFrom: null, sourceKind: "letter", authoredBySubject: true };
}

export function templateLine(prop: VerifiedProposition, ctx: StyleContext, options: { address: boolean; filler: boolean; signature: boolean }): string {
  const quote = prop.evidence[0]?.quote ?? prop.text.trim();
  const vocative = options.address ? addressAllowed(ctx.profile, ctx.listenerScope, ctx.viewerRelation, ctx.history) : null;
  let text = renderQuote({ quote, locale: ctx.locale, source: sourceFor(prop, ctx), vocative }).text;
  if (options.signature && prop.kind === "DIRECT") {
    const phrase = signatureAllowed(ctx.profile, { answerWords: words(text).length, history: ctx.signatureHistory, hiddenPhrases: ctx.hiddenPhrases });
    if (phrase && !fold(text).includes(fold(phrase))) text = `${text} ${phrase}.`;
  }
  return text;
}

export function presentLines(props: VerifiedProposition[], ctx: StyleContext, rendered: readonly string[]): { lines: OutputLine[]; usedSignature: boolean } {
  const inputs: VoiceInputLine[] = props.map((prop, index) => {
    const quote = prop.evidence[0]?.quote ?? prop.text;
    const source = sourceFor(prop, ctx);
    const text = rendered[index] ?? prop.text;
    const authored = source?.authoredBySubject !== false && prop.kind !== "CORROBORATED";
    const unitId = prop.evidence[0]?.unitId ?? "";
    const conflict = !authored && ctx.conflictUnitIds?.has(unitId) === true;
    // Contributor text never enters TTS directly (ADR 0011 §2 own_words_only); planVoice emits a catalogue bridge instead.
    const speakCandidate = authored ? text : "";
    return {
      text,
      quotes: prop.evidence.map((item) => item.quote),
      authoredBySubject: authored,
      relation: source?.relation ?? null,
      translated: prop.translated === true,
      speakCandidate,
      conflict,
      caption: quoteCaption({
        quote,
        answerLocale: ctx.locale,
        paraphrase: prop.translated ? prop.text : null,
        entailed: prop.translated === true,
      }),
    };
  });
  let lines = planVoice({ lines: inputs, question: ctx.question ?? "", locale: ctx.locale });
  const answerWords = words(lines.map((line) => line.text).join(" ")).length;
  const phrase = signatureAllowed(ctx.profile, { answerWords, history: ctx.signatureHistory, hiddenPhrases: ctx.hiddenPhrases });
  let usedSignature = lines.some((line) => phrase != null && line.voice === "SPEAK" && line.speakText?.includes(phrase));
  if (phrase && !usedSignature) {
    const index = lines.findIndex((line) => line.voice === "SPEAK" && !line.bridge && line.relation == null && line.speakText && !line.speakText.includes(phrase));
    const line = index >= 0 ? lines[index] : undefined;
    if (line?.speakText && !line.speakText.includes(`"`)) {
      const next = `${line.speakText} ${phrase}.`;
      lines[index] = { ...line, text: `${line.text} ${phrase}.`, speakText: next };
      usedSignature = true;
    } else if (line?.speakText) {
      const next = `${line.speakText} ${phrase}.`;
      lines[index] = { ...line, text: `${line.text} ${phrase}.`, speakText: next };
      usedSignature = true;
    }
  }
  return { lines, usedSignature };
}

/** Profile address terms that fit this listener. Empty without a known relation (P3-1, P3-2). */
export function validAddressTerms(profile: StyleProfile | null, listenerScope: string | null, viewerRelation: string | null | undefined): string[] {
  if (!profile || profile.fidelity === "NONE") return [];
  if (profile.relationshipScope && profile.relationshipScope !== listenerScope) return [];
  return renderStyleGuide(profile, { relationshipScope: listenerScope }).addressTerms.filter((term) => termAllowedForListener(term, viewerRelation));
}

function styleNotes(profile: StyleProfile | null, listenerScope: string | null, viewerRelation: string | null | undefined): string[] {
  if (!profile || profile.fidelity === "NONE") return [];
  const notes: string[] = [];
  const length = profile.sentenceLength;
  if (length) notes.push(length.p50Words <= 12 ? "Prefer short spoken lines." : "Prefer medium spoken lines.");
  for (const term of validAddressTerms(profile, listenerScope, viewerRelation).slice(0, 3)) notes.push(`Address term for this listener: ${term}`);
  const self = profile.selfReference[0]?.text;
  if (self) notes.push(`Self-reference the person used: ${self}. Do not add another.`);
  for (const filler of profile.fillers.slice(0, 2)) notes.push(`Optional filler, rare: ${filler.text}`);
  for (const phrase of profile.signaturePhrases.slice(0, 2)) notes.push(`Signature phrase, at most once: ${phrase.text}`);
  return notes;
}

function allowedStyleTokens(profile: StyleProfile | null, listenerScope: string | null, viewerRelation: string | null | undefined): string[] {
  if (!profile) return [];
  return [
    ...validAddressTerms(profile, listenerScope, viewerRelation),
    ...profile.fillers.map((item) => item.text),
    ...profile.signaturePhrases.map((item) => item.text),
    ...profile.discourseMarkers.map((item) => item.text),
    ...profile.selfReference.map((item) => item.text),
  ];
}

/** Vietnamese first-person words the drift check guards. Kin self-references ("mẹ", "ba") are caught by the kin rule. */
const SELF_WORDS_VI = new Set(["toi", "minh", "tao", "tui"]);
/** Kin words that are also ordinary English words. They count only in a Vietnamese context. */
const AMBIGUOUS_ASCII_KIN = new Set(["me", "ban", "co", "di", "ma", "bo", "em", "chi", "anh", "con", "ba", "ong", "chu", "bac", "chau"]);
const EN_ADDRESS = new Set(["love", "dear", "mate", "darling", "sweetheart"]);
const VI_DIACRITIC = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/iu;

/** English address words count only where they open a vocative ("Dear, ...", "..., mate."). */
function englishVocativeWords(text: string): Set<string> {
  const found = new Set<string>();
  const re = /(?:^|[.!?]\s+|,\s*)([A-Za-z]+)\s*[,!]/g;
  for (const match of text.matchAll(re)) {
    const word = fold(match[1] ?? "");
    if (EN_ADDRESS.has(word)) found.add(word);
  }
  return found;
}

export function driftReasons(
  styled: string,
  prop: VerifiedProposition,
  profile: StyleProfile | null,
  options: { viewerRelation?: string | null; listenerScope?: string | null } = {},
): string[] {
  const reasons: string[] = [];
  const allowed = [prop.text, ...prop.evidence.map((item) => item.quote), ...allowedStyleTokens(profile, options.listenerScope ?? null, options.viewerRelation)].join("\n");
  const allowedFold = fold(allowed);
  // Kin and self words are compared token by token, so "con" never passes as part of another word.
  const ownText = `${prop.text}\n${prop.evidence.map((item) => item.quote).join("\n")}`;
  const ownTokens = new Set(fold(ownText).split(/[^\p{L}\p{N}]+/u));
  const validLead = new Set(validAddressTerms(profile, options.listenerScope ?? null, options.viewerRelation).map((term) => leadingAddressWord(term)).filter((w): w is string => w !== null));
  const profileSelf = new Set((profile?.selfReference ?? []).flatMap((item) => fold(item.text).split(/[^\p{L}\p{N}]+/u)));
  const viContext = VI_DIACRITIC.test(styled) || VI_DIACRITIC.test(ownText);
  const enVocatives = englishVocativeWords(styled);
  for (const token of new Set(fold(styled).split(/[^\p{L}\p{N}]+/u))) {
    if (!token || ownTokens.has(token) || profileSelf.has(token) || validLead.has(token)) continue;
    if (EN_ADDRESS.has(token)) {
      if (enVocatives.has(token)) reasons.push(`address:${token}`);
      continue;
    }
    if (AMBIGUOUS_ASCII_KIN.has(token) && !viContext) continue;
    if (KIN_ADDRESS_WORDS.has(token)) reasons.push(`address:${token}`);
    else if (SELF_WORDS_VI.has(token)) reasons.push(`self:${token}`);
  }
  for (const number of numbersIn(styled)) {
    if (!allowed.includes(number)) reasons.push(`number:${number}`);
  }
  for (const month of monthWords(styled)) {
    if (!allowedFold.includes(month)) reasons.push(`date:${month}`);
  }
  for (const name of properNames(styled)) {
    if (!allowedFold.includes(fold(name))) reasons.push(`name:${name}`);
  }
  if (isNegative(styled) !== isNegative(`${prop.text}\n${prop.evidence.map((item) => item.quote).join("\n")}`)) {
    reasons.push("negation");
  }
  const propWords = Math.max(1, words(prop.text).length);
  if (words(styled).length > Math.ceil(propWords * LENGTH_RATIO) + LENGTH_SLACK) reasons.push("length");
  for (const phrase of feelingPhrases(styled)) {
    if (!allowedFold.includes(phrase)) reasons.push(`feeling:${phrase}`);
  }
  for (const evidence of prop.evidence) {
    if (!styled.includes(evidence.quote)) reasons.push("quote_missing");
  }
  return reasons;
}

function hasQuote(text: string, quote: string): boolean {
  if (text.includes(quote)) return true;
  const body = quote.trim();
  if (body.length < 2) return false;
  const lowered = body.slice(0, 1).toLocaleLowerCase("vi") + body.slice(1);
  return lowered !== body && text.includes(lowered);
}

export function speakable(text: string, prop: VerifiedProposition): string {
  if (prop.evidence.every((item) => hasQuote(text, item.quote))) return text;
  const quotes = prop.evidence.map((item) => item.quote).join(" ");
  if (hasQuote(text, quotes)) return text;
  return `${text.replace(/[.?!]?$/, "")}. ${quotes}`.trim();
}

export async function composeStyle(
  router: Router | null,
  verified: VerifiedProposition[],
  ctx: StyleContext,
  options: { signal?: AbortSignal; deadlineMs?: number; allowModel?: boolean; turnId?: string } = {},
): Promise<{ lines: StyledLine[]; provider: string | null; model: string | null }> {
  const templates = verified.map((prop, index) => {
    const line = templateLine(prop, ctx, {
      address: index === 0,
      filler: false,
      signature: false,
    });
    return speakable(line, prop);
  });
  const lines: StyledLine[] = templates.map((text, index) => ({
    id: verified[index]!.id,
    text,
    styled: false,
    driftReasons: [],
  }));
  const later = verified.slice(1).filter((prop) => {
    if (prop.kind === "CORROBORATED") return false;
    return !prop.evidence.some((item) => bareDeixisQuote(item.quote));
  });
  const allowModel = options.allowModel !== false && router && ctx.profile && ctx.profile.fidelity !== "NONE" && later.length > 0;
  if (!allowModel || !router) return { lines, provider: null, model: null };
  const deadlineMs = options.deadlineMs ?? 2_000;
  try {
    const reply = await withDeadline(deadlineMs, options.signal, (signal) => completeTask(router, "style_composition", {
      messages: [
        { role: "system", content: STYLE_PROMPT.text },
        { role: "user", content: styleUserText(later.map((item) => ({ id: item.id, text: item.text })), styleNotes(ctx.profile, ctx.listenerScope, ctx.viewerRelation)) },
      ],
      schema: STYLE_JSON_SCHEMA,
      schemaName: "styled_lines",
      maxTokens: 800,
      temperature: 0,
      deadlineMs,
      signal,
    }));
    const parsed = StyledOutputSchema.safeParse(readModelJson(reply));
    if (!parsed.success) return { lines, provider: reply.provider, model: reply.model };
    const byId = new Map(parsed.data.lines.map((line) => [line.id, line.text.trim()]));
    for (let i = 1; i < verified.length; i++) {
      const prop = verified[i]!;
      const styled = byId.get(prop.id);
      if (!styled) continue;
      const reasons = driftReasons(styled, prop, ctx.profile, { viewerRelation: ctx.viewerRelation, listenerScope: ctx.listenerScope });
      if (reasons.length > 0 || prop.kind === "CORROBORATED" || prop.evidence.some((item) => bareDeixisQuote(item.quote))) {
        lines[i] = { id: prop.id, text: templates[i]!, styled: false, driftReasons: reasons };
        continue;
      }
      lines[i] = { id: prop.id, text: speakable(styled, prop), styled: true, driftReasons: [] };
    }
    const capped = capFillers({
      lines,
      props: verified,
      templates,
      profile: ctx.profile,
      turnId: options.turnId ?? verified.map((prop) => `${prop.id}:${prop.text}`).join("|"),
    });
    return { lines: capped, provider: reply.provider, model: reply.model };
  } catch {
    return { lines, provider: null, model: null };
  }
}
