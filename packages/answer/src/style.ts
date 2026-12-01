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
import { hasDeixis, renderQuote, termConflicts, type FrameSource } from "./frames";
import { planVoice, type VoiceInputLine } from "./voice";
import { quoteCaption } from "./language";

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
};

const LENGTH_RATIO = 1.5;
const LENGTH_SLACK = 6;

export function addressAllowed(profile: StyleProfile | null, listenerScope: string | null, viewerRelation?: string | null): string | null {
  if (!profile || profile.fidelity === "NONE") return null;
  if (profile.relationshipScope && profile.relationshipScope !== listenerScope) return null;
  const guide = renderStyleGuide(profile, { relationshipScope: listenerScope });
  const term = guide.addressTerms.find((item) => item.trim().length > 0 && !termConflicts(item, viewerRelation));
  return term?.trim() ?? null;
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
  const vocative = options.address ? addressAllowed(ctx.profile, ctx.listenerScope, ctx.viewerRelation) : null;
  let text = renderQuote({ quote, locale: ctx.locale, source: sourceFor(prop, ctx), vocative }).text;
  if (options.filler && prop.kind === "DIRECT") {
    const filler = fillerAllowed(ctx.profile);
    if (filler && !fold(text).includes(fold(filler))) {
      const lead = vocative && text.startsWith(`${vocative}, `) ? `${vocative}, ` : "";
      text = lead ? `${lead}${filler}, ${text.slice(lead.length)}` : `${filler}, ${text}`;
    }
  }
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
    const framed = renderQuote({ quote, locale: ctx.locale, source, vocative: null });
    const framedSpeech = prop.kind === "CORROBORATED" || framed.text !== quote;
    const authored = source?.authoredBySubject !== false && prop.kind !== "CORROBORATED";
    const unitId = prop.evidence[0]?.unitId ?? "";
    return {
      text,
      quotes: prop.evidence.map((item) => item.quote),
      authoredBySubject: authored,
      relation: source?.relation ?? null,
      translated: prop.translated === true,
      speakCandidate: framedSpeech ? framed.speakCandidate : quote,
      conflict: !authored && ctx.conflictUnitIds?.has(unitId) === true,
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
  let usedSignature = false;
  if (phrase) {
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

function styleNotes(profile: StyleProfile | null): string[] {
  if (!profile || profile.fidelity === "NONE") return [];
  const notes: string[] = [];
  const length = profile.sentenceLength;
  if (length) notes.push(length.p50Words <= 12 ? "Prefer short spoken lines." : "Prefer medium spoken lines.");
  for (const term of profile.addressTerms.slice(0, 3)) notes.push(`Address term: ${term.text}`);
  for (const filler of profile.fillers.slice(0, 2)) notes.push(`Filler: ${filler.text}`);
  for (const phrase of profile.signaturePhrases.slice(0, 2)) notes.push(`Signature phrase, at most once: ${phrase.text}`);
  return notes;
}

function allowedStyleTokens(profile: StyleProfile | null): string[] {
  if (!profile) return [];
  return [...profile.addressTerms, ...profile.fillers, ...profile.signaturePhrases, ...profile.discourseMarkers, ...profile.selfReference].map((item) => item.text);
}

export function driftReasons(styled: string, prop: VerifiedProposition, profile: StyleProfile | null): string[] {
  const reasons: string[] = [];
  const allowed = [prop.text, ...prop.evidence.map((item) => item.quote), ...allowedStyleTokens(profile)].join("\n");
  const allowedFold = fold(allowed);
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
  options: { signal?: AbortSignal; deadlineMs?: number; allowModel?: boolean } = {},
): Promise<{ lines: StyledLine[]; provider: string | null; model: string | null }> {
  const templates = verified.map((prop, index) => {
    const line = templateLine(prop, ctx, {
      address: index === 0,
      filler: index === 0,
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
  const allowModel = options.allowModel !== false && router && ctx.profile && ctx.profile.fidelity !== "NONE" && verified.length > 1;
  if (!allowModel || !router) return { lines, provider: null, model: null };

  const later = verified.slice(1);
  const deadlineMs = options.deadlineMs ?? 2_000;
  try {
    const reply = await withDeadline(deadlineMs, options.signal, (signal) => completeTask(router, "style_composition", {
      messages: [
        { role: "system", content: STYLE_PROMPT.text },
        { role: "user", content: styleUserText(later.map((item) => ({ id: item.id, text: item.text })), styleNotes(ctx.profile)) },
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
      const reasons = driftReasons(styled, prop, ctx.profile);
      if (reasons.length > 0 || prop.kind === "CORROBORATED" || prop.evidence.some((item) => hasDeixis(item.quote))) {
        lines[i] = { id: prop.id, text: templates[i]!, styled: false, driftReasons: reasons };
        continue;
      }
      lines[i] = { id: prop.id, text: speakable(styled, prop), styled: true, driftReasons: [] };
    }
    return { lines, provider: reply.provider, model: reply.model };
  } catch {
    return { lines, provider: null, model: null };
  }
}
