import { createHash } from "node:crypto";
import { StyleFeatureSchema, StyleProfileSchema, type StyleProfile } from "../types";
import type { z } from "zod";

type StyleFeature = z.infer<typeof StyleFeatureSchema>;
import {
  BACKGROUND_PHRASE_FREQ,
  DEFAULT_MIN_PHRASE_COUNT,
  EN_DISCOURSE,
  EN_FILLER_PHRASES,
  EN_FILLERS,
  EN_STOP,
  FIDELITY_MIN_SEGMENTS,
  FIDELITY_MIN_WORDS_LOW,
  FIDELITY_MIN_WORDS_MEDIUM,
  FIDELITY_MIN_WORDS_NONE,
  NON_FILLER_TOKENS,
  SIGNATURE_PHRASE_MIN_SEGMENTS,
  SIGNATURE_PHRASE_MIN_USES,
  VI_DISCOURSE,
  VI_FILLER_SENTENCE_FINAL,
  VI_FILLERS,
  VI_FUNCTION_HINTS,
  VI_STOP,
} from "./constants";
import { speechMetricsFromSegments } from "./speech";
import type { BuildStyleProfileOpts, StyleSegment } from "./types";
import {
  guessTokenLanguage,
  isEnContraction,
  isFillerLikeEn,
  isStopwordOnly,
  multiWordMatch,
  ngramHasLeakage,
  splitSentences,
  tokenize,
} from "./tokenize";
import { extractAddressTerms, extractSelfReference } from "./vocative";

function evidenceManifestSha256(segments: StyleSegment[]): string {
  const rows = segments
    .map((s) => ({ id: s.id, version: s.version ?? 1 }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

function computeFidelity(wordCount: number, segmentCount: number): StyleProfile["fidelity"] {
  let level: StyleProfile["fidelity"] = "NONE";
  if (wordCount >= FIDELITY_MIN_WORDS_MEDIUM) level = "HIGH";
  else if (wordCount >= FIDELITY_MIN_WORDS_LOW) level = "MEDIUM";
  else if (wordCount >= FIDELITY_MIN_WORDS_NONE) level = "LOW";
  if (segmentCount < FIDELITY_MIN_SEGMENTS && level !== "NONE") {
    if (level === "HIGH") level = "MEDIUM";
    else if (level === "MEDIUM") level = "LOW";
    else level = "NONE";
  }
  return level;
}

function scorePhrase(phrase: string, count: number): number {
  const bg = BACKGROUND_PHRASE_FREQ[phrase] ?? 10;
  return count * (1 / (1 + Math.log10(bg + 1)));
}

function addFeature(map: Map<string, { count: number; ids: Set<string> }>, text: string, segmentId: string, n = 1): void {
  const key = text;
  const row = map.get(key) ?? { count: 0, ids: new Set<string>() };
  row.count += n;
  row.ids.add(segmentId);
  map.set(key, row);
}

function toFeatures(map: Map<string, { count: number; ids: Set<string> }>, max: number): StyleFeature[] {
  return [...map.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([text, { count, ids }]) => ({
      text,
      count,
      evidenceSegmentIds: [...ids].sort(),
    }));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

function sentenceEndIndexes(text: string, lang: "en" | "vi" | "mixed"): Set<number> {
  const ends = new Set<number>();
  let offset = 0;
  for (const sentence of splitSentences(text)) {
    const count = tokenize(sentence, lang).length;
    offset += count;
    if (count > 0) ends.add(offset - 1);
  }
  return ends;
}

/**
 * Counts listed words and phrases. A phrase in `sentenceFinalOnly` counts only where it ends a sentence.
 * Each occurrence is counted once.
 */
function collectListedFeatures(
  segments: StyleSegment[],
  lists: readonly string[],
  opts: { sentenceFinalOnly?: readonly string[] } = {},
): Map<string, { count: number; ids: Set<string> }> {
  const map = new Map<string, { count: number; ids: Set<string> }>();
  const finalOnly = new Set(opts.sentenceFinalOnly ?? []);
  const multi = lists.filter((p) => p.includes(" "));
  const single = new Set(lists.filter((p) => !p.includes(" ")));
  for (const seg of segments) {
    const tokens = tokenize(seg.text, seg.language);
    const ends = sentenceEndIndexes(seg.text, seg.language);
    for (let i = 0; i < tokens.length; i += 1) {
      const phrase = multi.find((p) => multiWordMatch(tokens, i, p));
      if (phrase) {
        const end = i + phrase.split(/\s+/).length - 1;
        if (!finalOnly.has(phrase) || ends.has(end)) addFeature(map, phrase, seg.id);
        i = end;
        continue;
      }
      const token = tokens[i]!;
      if (!single.has(token)) continue;
      if (finalOnly.has(token) && !ends.has(i)) continue;
      addFeature(map, token, seg.id);
    }
  }
  return map;
}

function collectEnFillers(segments: StyleSegment[]): Map<string, { count: number; ids: Set<string> }> {
  const map = new Map<string, { count: number; ids: Set<string> }>();
  for (const seg of segments) {
    const tokens = tokenize(seg.text, "en");
    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i]!;
      const phrase = EN_FILLER_PHRASES.find((p) => multiWordMatch(tokens, i, p));
      if (phrase) {
        addFeature(map, phrase, seg.id);
        i += phrase.split(" ").length - 1;
        continue;
      }
      if (EN_FILLERS.includes(t as (typeof EN_FILLERS)[number]) || isFillerLikeEn(t, tokens[i - 1], tokens[i + 1])) {
        addFeature(map, t, seg.id);
      }
    }
  }
  return map;
}

function collectFillers(segments: StyleSegment[]): StyleFeature[] {
  const en = collectEnFillers(segments);
  const vi = collectListedFeatures(segments, VI_FILLERS, { sentenceFinalOnly: VI_FILLER_SENTENCE_FINAL });
  for (const [k, v] of vi) {
    if (NON_FILLER_TOKENS.has(k)) continue;
    const row = en.get(k) ?? { count: 0, ids: new Set<string>() };
    row.count += v.count;
    for (const id of v.ids) row.ids.add(id);
    en.set(k, row);
  }
  return toFeatures(en, 20);
}

function collectDiscourse(segments: StyleSegment[]): StyleFeature[] {
  const en = collectListedFeatures(segments, EN_DISCOURSE);
  const vi = collectListedFeatures(segments, VI_DISCOURSE);
  for (const [k, v] of vi) {
    const row = en.get(k) ?? { count: 0, ids: new Set<string>() };
    row.count += v.count;
    for (const id of v.ids) row.ids.add(id);
    en.set(k, row);
  }
  return toFeatures(en, 20);
}

/** Words that carry no style alone: stop words, fillers and discourse particles. */
const FUNCTION_WORDS = new Set<string>([
  ...EN_STOP,
  ...VI_STOP,
  ...VI_FUNCTION_HINTS,
  ...EN_FILLERS,
  ...[...EN_FILLER_PHRASES, ...VI_FILLERS, ...VI_DISCOURSE, ...EN_DISCOURSE].flatMap((p) => p.split(" ")),
  "know",
  "mean",
]);

function collectSignaturePhrases(segments: StyleSegment[], minCount: number, originals: string[]): StyleFeature[] {
  const tallies = new Map<string, { count: number; ids: Set<string> }>();

  for (const seg of segments) {
    const tokens = tokenize(seg.text, seg.language);
    for (let n = 2; n <= 5; n += 1) {
      for (let i = 0; i <= tokens.length - n; i += 1) {
        const slice = tokens.slice(i, i + n);
        // Pure function-word n-grams ("in the", "you know") are never a signature (ADR 0010 §3).
        if (slice.every((t) => FUNCTION_WORDS.has(t))) continue;
        if (isStopwordOnly(slice)) continue;
        const phrase = slice.join(" ");
        if (ngramHasLeakage(phrase, originals)) continue;
        const row = tallies.get(phrase) ?? { count: 0, ids: new Set<string>() };
        row.count += 1;
        row.ids.add(seg.id);
        tallies.set(phrase, row);
      }
    }
  }

  // ADR 0010 §3: at least 5 uses across at least 3 approved segments, whatever the caller's minCount.
  const floor = Math.max(minCount, SIGNATURE_PHRASE_MIN_USES);
  const ranked = [...tallies.entries()]
    .filter(([, v]) => v.count >= floor && v.ids.size >= SIGNATURE_PHRASE_MIN_SEGMENTS)
    .map(([phrase, v]) => ({ phrase, ...v, score: scorePhrase(phrase, v.count) }))
    .sort((a, b) => b.score - a.score || b.count - a.count || a.phrase.localeCompare(b.phrase))
    .slice(0, 30);

  return ranked.map((r) => ({
    text: r.phrase,
    count: r.count,
    evidenceSegmentIds: [...r.ids].sort(),
  }));
}

export function buildStyleProfile(segments: StyleSegment[], opts: BuildStyleProfileOpts): StyleProfile {
  const minCount = opts.minCount ?? DEFAULT_MIN_PHRASE_COUNT;
  const originals = segments.map((s) => s.text);
  let sampleWords = 0;
  const sentenceLengths: number[] = [];
  let contractions = 0;
  let wordsForContraction = 0;
  let questions = 0;
  let exclamations = 0;
  let sentences = 0;
  let switches = 0;
  const langs = new Set<string>();

  const addressMap = new Map<string, { count: number; ids: Set<string> }>();
  const selfMap = new Map<string, { count: number; ids: Set<string> }>();

  for (const seg of segments) {
    const tokens = tokenize(seg.text, seg.language);
    sampleWords += tokens.length;
  langs.add(seg.language);

    for (const term of extractAddressTerms(seg.text, seg.language)) {
      addFeature(addressMap, term, seg.id);
    }
    for (const term of extractSelfReference(seg.text, seg.language)) {
      addFeature(selfMap, term, seg.id);
    }

    for (const sentence of splitSentences(seg.text)) {
      sentences += 1;
      const st = tokenize(sentence, seg.language);
      sentenceLengths.push(st.length);
      if (/\?/.test(sentence)) questions += 1;
      if (/!/.test(sentence)) exclamations += 1;
      if (seg.language === "en" || seg.language === "mixed") {
        for (const t of st) {
          wordsForContraction += 1;
          if (isEnContraction(t) || t.includes("n't")) contractions += 1;
        }
      }
      let prevLang: "en" | "vi" | null = null;
      for (const t of st) {
        const lang = guessTokenLanguage(t);
        if (prevLang && prevLang !== lang) switches += 1;
        prevLang = lang;
      }
    }
  }

  sentenceLengths.sort((a, b) => a - b);
  const meanWords =
    sentenceLengths.length > 0 ? sentenceLengths.reduce((a, b) => a + b, 0) / sentenceLengths.length : 0;
  const speech = speechMetricsFromSegments(segments);

  const profile = StyleProfileSchema.parse({
    locale: opts.locale,
    relationshipScope: opts.relationshipScope,
    sampleWords,
    sampleSegments: segments.length,
    signaturePhrases: collectSignaturePhrases(segments, minCount, originals),
    fillers: collectFillers(segments),
    discourseMarkers: collectDiscourse(segments),
    addressTerms: toFeatures(addressMap, 20),
    selfReference: toFeatures(selfMap, 10),
    sentenceLength:
      sentenceLengths.length > 0
        ? {
            meanWords: Math.round(meanWords * 100) / 100,
            p50Words: percentile(sentenceLengths, 50),
            p90Words: percentile(sentenceLengths, 90),
          }
        : null,
    contractionRate: wordsForContraction > 0 ? Math.round((contractions / wordsForContraction) * 1000) / 1000 : null,
    questionRate: sentences > 0 ? Math.round((questions / sentences) * 1000) / 1000 : null,
    exclamationRate: sentences > 0 ? Math.round((exclamations / sentences) * 1000) / 1000 : null,
    speech:
      speech.sampleSeconds > 0
        ? {
            wordsPerMinute: speech.wordsPerMinute,
            pauseRatio: speech.pauseRatio,
            sampleSeconds: speech.sampleSeconds,
          }
        : null,
    codeSwitching:
      sampleWords > 0
        ? {
            languages: [...langs].sort(),
            switchesPer100Words: Math.round((switches / sampleWords) * 10_000) / 100,
          }
        : null,
    fidelity: computeFidelity(sampleWords, segments.length),
    evidenceManifestSha256: evidenceManifestSha256(segments),
  });

  return profile;
}