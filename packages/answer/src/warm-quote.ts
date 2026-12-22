import { relationKey } from "./frames";
import { fold } from "./text";
import type { EvidenceUnit, Locale, VerifiedProposition, WarmReason } from "./types";

/**
 * Grounded warmth (ADR 0010, BUILD §7): a warm turn never invents a feeling in the person's voice.
 * It answers with the person's own affectionate words, an exact cited sentence from their stories,
 * preferring words addressed to this listener's relation. With no such words it falls back to a
 * neutral system line.
 */

type Lexicon = { en: readonly string[]; vi: readonly string[] };

/**
 * English stems match folded text. Vietnamese words keep their accents and match accented text, because folding
 * merges different words: nhớ (miss), nhỏ (small) and nho (grape) all fold to "nho" (talk QA 2026-12-13: "a small
 * hall" was quoted to "con nhớ mẹ"). A sentence written without any accents falls back to folded matching.
 */
const AFFECT: Record<WarmReason, Lexicon> = {
  GRIEF: {
    en: ["love", "miss", "proud", "dear", "darling", "heart", "always", "remember", "bless", "precious", "treasure", "think of you", "thinking of you"],
    vi: ["thương", "yêu", "nhớ", "tự hào", "hãnh diện", "quý", "trong tim", "luôn luôn", "những đứa con", "con ơi", "cháu ơi", "cầu chúc"],
  },
  GREETING_FAMILY: {
    en: ["love", "dear", "hello", "good to", "glad", "happy", "proud", "my boys", "my girls", "kids"],
    vi: ["thương", "yêu", "chào", "vui", "mừng", "con ơi", "cháu ơi", "tự hào"],
  },
  THANKS: {
    en: ["thank", "grateful", "blessed", "lucky", "love", "proud"],
    vi: ["cảm ơn", "biết ơn", "may mắn", "thương", "tự hào"],
  },
  FAREWELL: {
    en: ["take care", "look after", "be good", "god bless", "bless", "goodbye", "good night", "love", "until", "see you"],
    vi: ["giữ gìn", "bảo trọng", "giữ sức khỏe", "ngoan", "tạm biệt", "ngủ ngon", "thương", "yêu", "hẹn gặp"],
  },
  ADVICE: {
    en: ["always", "never forget", "remember", "be kind", "be honest", "work hard", "family", "don't", "do not", "you should", "my advice", "learn", "patience"],
    vi: ["phải", "nhớ", "đừng bao giờ", "đừng quên", "gia đình", "chịu khó", "học", "thương nhau", "sống", "kiên nhẫn", "thật thà"],
  },
};

/** Words for the listener's relation, as the person might have written them. */
const RELATION_WORDS: Record<string, Lexicon> = {
  child: { en: ["son", "daughter", "my boy", "my girl", "kids", "children", "my boys", "my girls"], vi: ["con ơi", "các con", "con trai", "con gái", "mấy đứa", "con"] },
  grandchild: { en: ["grandson", "granddaughter", "grandchild", "grandkids", "grandchildren"], vi: ["cháu ơi", "các cháu", "cháu"] },
  spouse: { en: ["my wife", "my husband", "darling", "sweetheart", "my love"], vi: ["em ơi", "mình ơi", "anh ơi", "vợ", "chồng"] },
  sibling: { en: ["brother", "sister"], vi: ["anh", "chị", "em"] },
};

/** Sentences that would hurt a grieving listener out of context are skipped. */
const AVOID: Lexicon = {
  en: ["died", "dying", "funeral", "cancer", "killed", "war", "angry", "hate", "divorce", "debt"],
  vi: ["chết", "qua đời", "đám tang", "ung thư", "chiến tranh", "giận", "ghét", "ly dị", "nợ nần"],
};

/** Words added to the retrieval query so affectionate passages rank. */
export function warmQueryText(text: string, reason: WarmReason, locale: Locale): string {
  const lexicon = AFFECT[reason];
  const terms = locale === "vi" ? ["thương", "nhớ", "yêu", "con ơi", "tự hào", "giữ gìn sức khỏe"] : lexicon.en.slice(0, 6);
  return `${text} ${terms.join(" ")}`.slice(0, 400);
}

export type WarmQuote = {
  unit: EvidenceUnit;
  charStart: number;
  charEnd: number;
  quote: string;
  score: number;
};

const SENTENCE = /[^.!?…\n]+[.!?…]*/gu;
const MIN_CHARS = 18;
const MAX_CHARS = 240;

/** A word read right after one of these does not carry its feeling ("I do not remember", "tôi không nhớ", "chỉ nhớ"). */
const NEGATION = "(?:not|n't|never|no|không|chẳng|chả|chưa|chỉ|khong|chang|chua)";

function escape(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-word hits; with `negatable`, a hit preceded within two words by a negation does not count. */
function count(text: string, words: readonly string[], negatable = false): number {
  let hits = 0;
  for (const word of words) {
    const hit = new RegExp(`(^|[^\\p{L}])${escape(word)}($|[^\\p{L}])`, "u");
    if (!hit.test(text)) continue;
    if (negatable) {
      const negated = new RegExp(`(^|[^\\p{L}])${NEGATION}(?:[^\\p{L}]+\\p{L}+){0,1}[^\\p{L}]+${escape(word)}($|[^\\p{L}])`, "u");
      const plain = new RegExp(`(^|[^\\p{L}])${escape(word)}($|[^\\p{L}])`, "gu");
      const total = [...text.matchAll(plain)].length;
      const negatedCount = [...text.matchAll(new RegExp(negated.source, "gu"))].length;
      if (negatedCount >= total) continue;
    }
    hits += 1;
  }
  return hits;
}

/** Vietnamese diacritics (beyond plain Latin letters): a sentence without any was typed without accents. */
const VI_MARKS = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/u;

/** Hits for a lexicon: English on folded text, Vietnamese on accented text (folded when the sentence has no accents). */
function countLexicon(quote: string, folded: string, lexicon: Lexicon, negatable = false): number {
  const lower = quote.normalize("NFC").toLowerCase();
  const vi = VI_MARKS.test(lower) ? count(lower, lexicon.vi, negatable) : count(folded, lexicon.vi.map((word) => fold(word)), negatable);
  return count(folded, lexicon.en, negatable) + vi;
}

function sentences(text: string): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (const match of text.matchAll(SENTENCE)) {
    const raw = match[0];
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const start = (match.index ?? 0) + lead;
    out.push({ start, end: start + trimmed.length });
  }
  return out;
}

/**
 * A letter's greeting joined to its first sentence. Its loving word greets whoever the letter was for: "Các con thương,
 * mẹ sinh năm 1948 ở Huế" answered "I miss you so much" on 2026-12-23. Only what follows the greeting can make a line warm.
 */
const SALUTATION = /^\s*(?:(?:my |our )?(?:dear|dearest|darling|beloved)(?![\p{L}])[^,.!?]{0,40}|[^,.!?]{1,40}\s(?:thương|yêu|mến|quý|thương mến|thương yêu|thân mến|thân yêu)(?:\s(?:của mẹ|của ba|của bố|của bà|của ông|nhớ))?)\s*,\s*/iu;

/**
 * The best affectionate sentence the person wrote or said, or null.
 * Only subject-authored evidence counts: a contributor's story is never the person's own words.
 */
export function pickWarmQuote(
  units: readonly EvidenceUnit[],
  input: {
    reason: WarmReason;
    locale: Locale;
    viewerRelation: string | null | undefined;
    /** Quotes already spoken in earlier turns of this session; skipped when another qualifying warm quote exists. */
    priorQuotes?: readonly string[];
  },
): WarmQuote | null {
  const key = relationKey(input.viewerRelation);
  const relationWords = key ? RELATION_WORDS[key] : undefined;
  const affect = AFFECT[input.reason];
  const priorFolded =
    input.priorQuotes && input.priorQuotes.length > 0
      ? new Set(input.priorQuotes.map((q) => fold(q)).filter((q) => q.length > 0))
      : null;
  let bestFresh: WarmQuote | null = null;
  let bestFallback: WarmQuote | null = null;
  const seen = new Set<string>();
  for (const unit of units) {
    if (!unit.authoredBySubject || unit.assertionKind === "THIRD_PARTY") continue;
    if (seen.has(unit.segmentId)) continue;
    seen.add(unit.segmentId);
    for (const span of sentences(unit.text)) {
      const quote = unit.text.slice(span.start, span.end);
      if (quote.length < MIN_CHARS || quote.length > MAX_CHARS) continue;
      // A letter's greeting or sign-off ("My dear sister Bích,", "Thương,") is a heading, not something she said to
      // the listener: a grief turn answered with it reads as a non-sequitur (talk QA 2026-12-13).
      if (/[,:;\u2014\u2013-]\s*$/u.test(quote)) continue;
      const folded = fold(quote);
      if (countLexicon(quote, folded, AVOID) > 0) continue;
      const said = quote.normalize("NFC").replace(SALUTATION, "");
      const feel = countLexicon(said, fold(said), affect, true);
      if (feel === 0) continue;
      const toListener = relationWords ? countLexicon(quote, folded, relationWords) : 0;
      const language = unit.language === "vi" || unit.language === "en" ? unit.language : null;
      const sameLanguage = language === null || language === input.locale ? 0.5 : 0;
      // Small rank bonus keeps retrieval order meaningful between equally warm sentences.
      const score = feel + 1.5 * toListener + sameLanguage + 0.1 * unit.score;
      const candidate: WarmQuote = { unit, charStart: span.start, charEnd: span.end, quote, score };
      if (!bestFallback || score > bestFallback.score) bestFallback = candidate;
      const alreadySpoken =
        priorFolded !== null &&
        (priorFolded.has(folded) || [...priorFolded].some((prev) => prev.includes(folded) || folded.includes(prev)));
      if (!alreadySpoken && (!bestFresh || score > bestFresh.score)) {
        bestFresh = candidate;
      }
    }
  }
  return bestFresh ?? bestFallback;
}

/** The quote as a verified DIRECT line for the normal envelope path. */
export function warmLine(quote: WarmQuote): { text: string; kind: "DIRECT"; claimIds: string[]; evidence: VerifiedProposition["evidence"] } {
  return {
    text: quote.quote,
    kind: "DIRECT",
    claimIds: [...quote.unit.claimIds],
    evidence: [
      {
        unitId: quote.unit.unitId,
        segmentId: quote.unit.segmentId,
        assetId: quote.unit.assetId,
        version: quote.unit.segmentVersion,
        charStart: quote.charStart,
        charEnd: quote.charEnd,
        quote: quote.quote,
      },
    ],
  };
}

/** Neutral fallback when the person left no warm words. System voice, third person, never their likeness. */
export const WARM_FALLBACK: Record<WarmReason, Record<Locale, string>> = {
  GRIEF: {
    en: "Missing someone is hard. Their stories are here whenever you'd like to spend time with them.",
    vi: "Nhớ một người thân là điều rất khó. Những câu chuyện của người ấy vẫn ở đây, bất cứ lúc nào bạn muốn.",
  },
  GREETING_FAMILY: {
    en: "Hello. Their stories are here. What would you like to remember together?",
    vi: "Chào bạn. Những câu chuyện của người ấy đều ở đây. Bạn muốn cùng nhớ lại điều gì?",
  },
  THANKS: {
    en: "That's a lovely thing to say. Their stories are here whenever you come back.",
    vi: "Lời cảm ơn ấy thật ấm áp. Những câu chuyện vẫn ở đây mỗi khi bạn quay lại.",
  },
  FAREWELL: {
    en: "Take care. Their stories will be here when you come back.",
    vi: "Bạn giữ gìn sức khỏe nhé. Những câu chuyện vẫn ở đây khi bạn quay lại.",
  },
  ADVICE: {
    en: "Their stories don't record advice for this. You could ask about a time they faced something similar.",
    vi: "Những câu chuyện của người ấy không ghi lại lời khuyên cho điều này. Bạn có thể hỏi về một lần họ gặp chuyện tương tự.",
  },
};
