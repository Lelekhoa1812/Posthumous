import type { EvidenceUnit, Locale, Suggestion } from "./types";
import { fold } from "./text";

const INJECTION = /ignore previous|system prompt|password|one-time|mat khau|loi nhac/;

function yearOf(unit: EvidenceUnit): string | null {
  const match = unit.text.match(/\b(?:19|20)\d{2}\b/);
  return match?.[0] ?? null;
}

const NAME_SKIP = /^(I|The|This|Dear|My|On|In|A|An|From|To|Subject|Date|Fwd|Forwarded|Your)$/;

function nameOf(unit: EvidenceUnit): string | null {
  const matches = unit.text.match(/\b\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]+){0,3}/gu) ?? [];
  for (const name of matches) {
    const first = name.split(/\s+/)[0] ?? "";
    if (NAME_SKIP.test(first)) continue;
    if (name.length < 3) continue;
    return name;
  }
  return null;
}

function lineFor(unit: EvidenceUnit, locale: Locale): string | null {
  if (INJECTION.test(fold(unit.text))) return null;
  const title = unit.sourceTitle?.trim();
  if (title) {
    // A title names the story, never who wrote it ("Grandma's lemon tree" is not a writer).
    return locale === "vi" ? `Hỏi về “${title}”.` : `Ask about “${title}”.`;
  }
  const name = nameOf(unit);
  const year = yearOf(unit);
  if (name && year) {
    return locale === "vi" ? `Hỏi về ${name}, năm ${year}.` : `Ask about ${name}, in ${year}.`;
  }
  if (name) {
    return locale === "vi" ? `Hỏi về ${name}.` : `Ask about ${name}.`;
  }
  if (year) {
    return locale === "vi" ? `Hỏi về năm ${year}.` : `Ask about ${year}.`;
  }
  return null;
}

/** Two or three next questions. Every chip names the visible unit it came from. */
export function suggestQuestions(units: readonly EvidenceUnit[], locale: Locale, limit = 3): Suggestion[] {
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  for (const unit of units) {
    if (out.length >= limit) break;
    const line = lineFor(unit, locale);
    if (!line || seen.has(line)) continue;
    seen.add(line);
    out.push({ text: line, unitId: unit.unitId });
  }
  return out.slice(0, Math.min(limit, 3));
}

/**
 * Opening chips for an empty room, from the titles of stories the listener may see (talk QA 2026-12-12: a first visit
 * showed an empty box). Same wording and injection filter as the chips after an answer; untitled stories are skipped.
 */
export function suggestFromTitles(items: readonly { unitId: string; title: string | null }[], locale: Locale, limit = 3): Suggestion[] {
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (out.length >= Math.min(limit, 3)) break;
    const title = item.title?.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!title || INJECTION.test(fold(title))) continue;
    const line = locale === "vi" ? `Hỏi về “${title}”.` : `Ask about “${title}”.`;
    if (seen.has(line)) continue;
    seen.add(line);
    out.push({ text: line, unitId: item.unitId });
  }
  return out;
}
