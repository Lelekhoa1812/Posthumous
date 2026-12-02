/**
 * The single shape of `segments.language_spans`. Writers use the canonical `language` key.
 * Readers also accept the legacy `lang` key, so older rows keep their language.
 */
export type SegmentLanguage = "en" | "vi" | "mixed";

export type LanguageSpan = { language: SegmentLanguage; start: number; end: number };

export function languageSpansFor(language: SegmentLanguage, textLength: number): LanguageSpan[] {
  return [{ language, start: 0, end: textLength }];
}

/**
 * Returns the segment language, or null when no supported tag exists.
 * A missing tag is not guessed as English: the caller leaves that segment out of language features.
 */
export function segmentLanguageFromSpans(spans: unknown): SegmentLanguage | null {
  if (!Array.isArray(spans) || spans.length === 0) return null;
  const first = spans[0] as { language?: unknown; lang?: unknown } | null;
  const tag = typeof first?.language === "string" ? first.language : typeof first?.lang === "string" ? first.lang : null;
  if (tag === "en" || tag === "vi" || tag === "mixed") return tag;
  return null;
}
