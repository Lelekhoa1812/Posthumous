/**
 * Style stays on the surface. Sentence 1 is a template. Later sentences may use the model
 * when time remains. Drift keeps the template.
 */
import { completeTask, type Router } from "@posthumous/router";
import type { StyleProfile } from "@posthumous/memory";
import { StyledOutputSchema, type Locale, type StyledLine, type VerifiedProposition } from "./types";
import { STYLE_JSON_SCHEMA, STYLE_PROMPT, styleUserText } from "./prompts";
import { feelingPhrases, fold, isNegative, monthWords, numbersIn, properNames, words } from "./text";
import { readModelJson } from "./model-json";
import { withDeadline } from "./deadline";

export type StyleContext = {
  profile: StyleProfile | null;
  /** Audience id for this listener. Address terms apply only when the profile scope matches, or the profile has no scope. */
  listenerScope: string | null;
  locale: Locale;
  /** Teller metadata for CORROBORATED lines. The server adds the name. The model does not. */
  sources?: ReadonlyMap<string, { relation: string | null; title: string | null }>;
};

const RELATION_VI: Record<string, string> = {
  cousin: "anh em họ",
  friend: "bạn",
  aunt: "cô",
  uncle: "chú",
  sister: "chị",
  brother: "anh",
};

function attribute(text: string, prop: VerifiedProposition, ctx: StyleContext): string {
  if (prop.kind !== "CORROBORATED") return text;
  const source = ctx.sources?.get(prop.evidence[0]?.unitId ?? "");
  const title = source?.title?.trim();
  if (!title || text.includes(title)) return text;
  const relation = source?.relation?.trim() || "";
  if (ctx.locale === "vi") {
    const word = RELATION_VI[fold(relation)] ?? relation;
    const who = word ? `${word} ${title}` : title;
    return `${who} viết: ${text}`;
  }
  const who = relation ? `Your ${relation} ${title}` : title;
  return `${who} wrote: ${text}`;
}

const LENGTH_RATIO = 1.5;
const LENGTH_SLACK = 6;

export function addressAllowed(profile: StyleProfile | null, listenerScope: string | null): string | null {
  if (!profile || profile.fidelity === "NONE") return null;
  if (profile.relationshipScope && profile.relationshipScope !== listenerScope) return null;
  const term = profile.addressTerms.find((item) => item.evidenceSegmentIds.length > 0 && item.text.trim().length > 0);
  return term?.text.trim() ?? null;
}

function fillerAllowed(profile: StyleProfile | null): string | null {
  if (!profile || profile.fidelity === "NONE") return null;
  const filler = profile.fillers.find((item) => item.evidenceSegmentIds.length > 0 && words(item.text).length <= 2 && !/\d/.test(item.text));
  return filler?.text.trim() ?? null;
}

function signatureAllowed(profile: StyleProfile | null, proposition: string): string | null {
  if (!profile || profile.fidelity === "NONE") return null;
  const phrase = profile.signaturePhrases.find((item) => item.evidenceSegmentIds.length > 0 && item.text.trim().length > 0);
  if (!phrase) return null;
  const text = phrase.text.trim();
  if (/\d/.test(text)) return null;
  const names = properNames(text);
  const allowed = fold(proposition);
  if (names.some((name) => !allowed.includes(fold(name)))) return null;
  return text;
}

export function templateLine(prop: VerifiedProposition, ctx: StyleContext, options: { address: boolean; filler: boolean; signature: boolean }): string {
  let text = attribute(prop.text.trim(), prop, ctx);
  if (options.address) {
    const term = addressAllowed(ctx.profile, ctx.listenerScope);
    if (term && !fold(text).startsWith(fold(term))) text = `${term}, ${text}`;
  }
  if (options.filler) {
    const filler = fillerAllowed(ctx.profile);
    if (filler && !fold(text).includes(fold(filler))) {
      const comma = text.indexOf(",");
      text = comma > 0 ? `${text.slice(0, comma + 1)} ${filler},${text.slice(comma + 1)}` : `${filler}, ${text}`;
    }
  }
  if (options.signature && prop.kind === "DIRECT") {
    const phrase = signatureAllowed(ctx.profile, prop.text);
    if (phrase && !fold(text).includes(fold(phrase))) {
      const end = /[.?!]$/.test(text) ? text : `${text}.`;
      text = `${end} ${phrase}.`;
    }
  }
  return text;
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

export function speakable(text: string, prop: VerifiedProposition): string {
  if (prop.evidence.every((item) => text.includes(item.quote))) return text;
  const quotes = prop.evidence.map((item) => item.quote).join(" ");
  if (text.includes(quotes)) return text;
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
      signature: prop.kind === "DIRECT" && verified.length > 1 && index === verified.length - 1,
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
      if (reasons.length > 0) {
        lines[i] = { id: prop.id, text: templates[i]!, styled: false, driftReasons: reasons };
        continue;
      }
      lines[i] = { id: prop.id, text: attribute(speakable(styled, prop), prop, ctx), styled: true, driftReasons: [] };
    }
    return { lines, provider: reply.provider, model: reply.model };
  } catch {
    return { lines, provider: null, model: null };
  }
}
