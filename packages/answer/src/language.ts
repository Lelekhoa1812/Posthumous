import type { EvidencePack, Locale, VerifiedProposition } from "./types";
import { fold } from "./text";
import { languageNote, shownAsWritten, translationCaption } from "./templates";

const VI_HINT = new Set(["toi", "khong", "cua", "la", "va", "mot", "trong", "nay", "hom", "ngay", "nam", "thang", "em", "chi", "anh"]);
const EN_HINT = new Set(["the", "and", "was", "were", "that", "with", "from", "this", "have", "not", "did", "she", "her", "my", "dear", "sister", "brother", "mother", "father", "your", "love", "hello"]);

export type TextLanguage = Locale | "mixed" | "unknown";

function stripCapitalNameMarks(input: string): string {
  return input.replace(/\b\p{Lu}[\p{L}'’.-]+\b/gu, (word) => word.normalize("NFD").replace(/\p{M}/gu, ""));
}

// English function words that are not also Vietnamese words typed without accents (me, do, to, an, so and the like are left out).
const EN_FUNCTION = new Set("who what when where why how which is was were are did does the about of and she her he his with tell that this from for have had they it went back family trip".split(" "));

/**
 * The language a question or narrator sentence is written in, or null when it does not say (a bare name, Vietnamese typed
 * without accents). Capitalised words are left out, because an English sentence may hold "Huế" or "Bà Linh".
 */
export function sentenceLanguage(input: string): Locale | null {
  const words = input.normalize("NFC").split(/[^\p{L}'’]+/u).filter(Boolean);
  const vi = words.filter((word) => !/^\p{Lu}/u.test(word) && /[^\x00-\x7f'’]/.test(word)).length;
  const enWords = words.filter((word) => EN_FUNCTION.has(word.toLowerCase()));
  const en = enWords.length;
  if (vi === 0 && en === 0) return null;
  // Vietnamese thế typed without accents is "the", which is also an English function word.
  if (vi === 0 && enWords.every((word) => word.toLowerCase() === "the") && textLanguage(input) === "vi") return null;
  return vi >= en ? "vi" : "en";
}

/** Coarse language of a span. Mixed text is not treated as a translation of itself. */
export function textLanguage(input: string): TextLanguage {
  const folded = fold(input);
  if (!folded) return "unknown";
  const marks = /[ăâêôơưđàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵ]/i.test(stripCapitalNameMarks(input));
  const tokens = folded.split(/[^\p{L}\p{N}]+/u).filter((token) => token.length > 1);
  let vi = 0;
  let en = 0;
  for (const token of tokens) {
    if (VI_HINT.has(token)) vi += 1;
    if (EN_HINT.has(token)) en += 1;
  }
  if (marks || vi >= 1) {
    if (en >= 2) return "mixed";
    return "vi";
  }
  if (en >= 1 || /[a-z]/.test(folded)) return "en";
  return "unknown";
}

export type SpokenLanguages = {
  listener: Locale;
  subjectLocale: Locale | null;
  keeperLanguages: readonly Locale[];
  evidenceLanguages: readonly Locale[];
};

/** ADR 0010 §2. Answer in the listener's language only when the person is known to have used it. */
export function chooseAnswerLanguage(input: SpokenLanguages): { locale: Locale; inListenerLanguage: boolean } {
  const spoken = new Set<Locale>();
  if (input.subjectLocale === "en" || input.subjectLocale === "vi") spoken.add(input.subjectLocale);
  for (const language of input.keeperLanguages) {
    if (language === "en" || language === "vi") spoken.add(language);
  }
  for (const language of input.evidenceLanguages) {
    if (language === "en" || language === "vi") spoken.add(language);
  }
  if (spoken.has(input.listener)) return { locale: input.listener, inListenerLanguage: true };
  const fallback = input.evidenceLanguages.find((language) => language === "en" || language === "vi") ?? input.subjectLocale ?? "en";
  const locale: Locale = fallback === "vi" ? "vi" : "en";
  return { locale, inListenerLanguage: false };
}

export function evidenceLanguages(pack: EvidencePack, profileLocale: string | null, profileLanguages: readonly string[]): Locale[] {
  const found = new Set<Locale>();
  for (const language of [profileLocale, ...profileLanguages]) {
    const code = language?.slice(0, 2);
    if (code === "en" || code === "vi") found.add(code);
  }
  for (const unit of pack.units) {
    if (!unit.authoredBySubject) continue;
    const marked = unit.language;
    if (marked === "en" || marked === "vi") found.add(marked);
    const detected = textLanguage(unit.text);
    if (detected === "en" || detected === "vi") found.add(detected);
  }
  return [...found];
}

/** A sentence in another language than its quote is a paraphrase. It cannot skip entailment. */
export function isTranslatedProposition(text: string, quotes: readonly string[]): boolean {
  const body = text.trim();
  if (!body) return false;
  if (quotes.some((quote) => quote.trim() === body)) return false;
  const quoteLang = textLanguage(quotes.join(" "));
  const propLang = textLanguage(body);
  if (quoteLang !== "en" && quoteLang !== "vi") return false;
  if (propLang !== "en" && propLang !== "vi") return false;
  return quoteLang !== propLang;
}

export function languageCaption(locale: Locale, inListenerLanguage: boolean): string | null {
  return inListenerLanguage ? null : languageNote(locale);
}

/**
 * A quote in the other language keeps its words.
 * An entailed paraphrase may be shown as a translation. Otherwise the note says the original language was kept.
 */
export function quoteCaption(input: { quote: string; answerLocale: Locale; paraphrase: string | null; entailed: boolean }): string | null {
  const lang = textLanguage(input.quote);
  if (lang !== "en" && lang !== "vi") return null;
  if (lang === input.answerLocale) return null;
  const paraphrase = input.paraphrase?.trim() ?? "";
  if (input.entailed && paraphrase && paraphrase !== input.quote.trim()) {
    return `${translationCaption(input.answerLocale)} ${paraphrase}`;
  }
  return shownAsWritten(input.answerLocale);
}

export function propositionQuotes(prop: VerifiedProposition): string[] {
  return prop.evidence.map((item) => item.quote);
}
