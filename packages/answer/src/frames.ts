import type { Locale } from "./types";
import { deixisFrame } from "./templates";
import { fold } from "./text";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const DEIXIS = /\b(yesterday|today|tomorrow|last week|last month|last year|next week|now(?!\s+and\s+then\b)|here(?!\s+(?:is|are)\b|['’]s\b)|this morning|hom qua|hom nay|ngay mai|tuan truoc|thang truoc|nam ngoai|bay gio|o day|sang nay)\b/;

const VI_KIN: Record<string, string> = {
  cousin: "anh họ",
  "anh ho": "anh họ",
  "chi ho": "chị họ",
  "em ho": "em họ",
  aunt: "cô",
  co: "cô",
  di: "dì",
  uncle: "chú",
  chu: "chú",
  bac: "bác",
  friend: "bạn",
  ban: "bạn",
  sister: "chị",
  chi: "chị",
  brother: "anh",
  anh: "anh",
  em: "em",
  mother: "mẹ",
  me: "mẹ",
  father: "ba",
  ba: "ba",
  bo: "bố",
  daughter: "con",
  son: "con",
  con: "con",
};

const EN_KIN: Record<string, string> = {
  cousin: "cousin",
  "anh ho": "cousin",
  "chi ho": "cousin",
  "em ho": "cousin",
  aunt: "aunt",
  co: "aunt",
  di: "aunt",
  uncle: "uncle",
  chu: "uncle",
  bac: "uncle",
  friend: "friend",
  ban: "friend",
  sister: "sister",
  chi: "sister",
  brother: "brother",
  anh: "brother",
  em: "sibling",
  mother: "mother",
  me: "mother",
  father: "father",
  ba: "father",
  bo: "father",
  daughter: "daughter",
  son: "son",
  con: "child",
};

/**
 * Address words a subject may use for each listener relation (folded, no diacritics).
 * Parent to child is "con"; grandparent to grandchild is "cháu". A relation missing here (or null)
 * gets no vocative at all. Spouse has no Vietnamese term, because the profile holds no gender or region data.
 */
type RelationKey = "child" | "grandchild" | "mother" | "father" | "sibling" | "aunt" | "uncle" | "cousin" | "spouse" | "friend";

const RELATION_KEY: Record<string, RelationKey> = {
  child: "child",
  daughter: "child",
  son: "child",
  con: "child",
  grandchild: "grandchild",
  chau: "grandchild",
  mother: "mother",
  mom: "mother",
  mum: "mother",
  me: "mother",
  ma: "mother",
  father: "father",
  dad: "father",
  ba: "father",
  bo: "father",
  sister: "sibling",
  brother: "sibling",
  sibling: "sibling",
  chi: "sibling",
  anh: "sibling",
  aunt: "aunt",
  co: "aunt",
  di: "aunt",
  uncle: "uncle",
  chu: "uncle",
  bac: "uncle",
  cousin: "cousin",
  "anh ho": "cousin",
  "chi ho": "cousin",
  "em ho": "cousin",
  spouse: "spouse",
  husband: "spouse",
  wife: "spouse",
  partner: "spouse",
  friend: "friend",
  ban: "friend",
};

const RELATION_ADDRESS: Record<RelationKey, ReadonlySet<string>> = {
  child: new Set(["con", "love", "sweetheart", "darling", "dear"]),
  grandchild: new Set(["chau", "love", "sweetheart", "darling", "dear"]),
  mother: new Set(["me", "ma", "love", "dear"]),
  father: new Set(["ba", "bo", "dear"]),
  sibling: new Set(["chi", "anh", "mate", "love", "dear"]),
  aunt: new Set(["co", "di", "dear"]),
  uncle: new Set(["chu", "bac", "dear"]),
  cousin: new Set(["anh", "chi", "em", "mate", "dear"]),
  spouse: new Set(["love", "darling", "sweetheart", "dear"]),
  friend: new Set(["ban", "anh", "chi", "mate", "dear"]),
};

/** Every kin or address word the product recognises. A term led by one of these is a kin term, not a name. */
export const KIN_ADDRESS_WORDS: ReadonlySet<string> = new Set([
  "con", "chau", "me", "ma", "ba", "bo", "ong", "chi", "anh", "em", "co", "di", "chu", "bac", "ban",
  "love", "sweetheart", "darling", "dear", "mate",
]);

export function relationKey(viewerRelation: string | null | undefined): RelationKey | null {
  const text = fold(viewerRelation ?? "").trim();
  if (!text) return null;
  return RELATION_KEY[text] ?? null;
}

/** The folded address word that leads a term, or null when the term is a bare name. */
export function leadingAddressWord(term: string): string | null {
  const first = fold(term).split(/[^\p{L}\p{N}]+/u).find((part) => part.length > 0);
  return first && KIN_ADDRESS_WORDS.has(first) ? first : null;
}

/** Address words valid for this listener. Empty when the relation is unknown. */
export function listenerAddressWords(viewerRelation: string | null | undefined): ReadonlySet<string> {
  const key = relationKey(viewerRelation);
  return key ? RELATION_ADDRESS[key] : new Set<string>();
}

/**
 * A profile term is usable only when its kin word fits this listener. A bare name fits any known
 * relation except a grandchild, where the attested term must be the kin word itself.
 */
export function termAllowedForListener(term: string, viewerRelation: string | null | undefined): boolean {
  const text = term.trim();
  if (!text) return false;
  const key = relationKey(viewerRelation);
  if (!key) return false;
  const lead = leadingAddressWord(text);
  if (lead) return RELATION_ADDRESS[key].has(lead);
  return key !== "grandchild";
}

/** First profile term that is attested speech to this listener, not a wrong kinship tic. */
export function listenerVocative(terms: readonly string[], viewerRelation: string | null | undefined): string | null {
  for (const term of terms) {
    const text = term.trim();
    if (!text) continue;
    if (!termAllowedForListener(text, viewerRelation)) continue;
    return text;
  }
  return null;
}

export type FrameSource = {
  relation: string | null;
  title: string | null;
  sourceDateText: string | null;
  timeFrom: string | null;
  sourceKind: "letter" | "story" | "recording" | null;
  authoredBySubject: boolean;
};

export function hasDeixis(input: string): boolean {
  return DEIXIS.test(fold(input));
}

const EMBEDDED_DATE =
  /\b(ngày|ngay)\s+\d{1,2}\b|\b(tháng|thang)\s+\d{1,2}\b|\b(năm|nam)\s+(19|20)\d{2}\b|\b\d{1,2}\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b|\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b|\b(19|20)\d{2}\b/;

/** True when a quote carries its own day, month, or year, not only a deictic word. */
export function quoteHasEmbeddedDate(input: string): boolean {
  return EMBEDDED_DATE.test(fold(input));
}

export function bareDeixisQuote(input: string): boolean {
  return hasDeixis(input) && !quoteHasEmbeddedDate(input);
}

export function formatSourceDate(timeFrom: string | null, sourceDateText: string | null, locale: Locale): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(timeFrom ?? "");
  if (iso) {
    const year = iso[1];
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (locale === "vi") return `${day} tháng ${month} năm ${year}`;
      return `${day} ${MONTHS[month - 1]} ${year}`;
    }
  }
  const text = sourceDateText?.trim();
  return text ? text : null;
}

export function kinLabel(locale: Locale, relation: string | null): string | null {
  if (!relation?.trim()) return null;
  const key = fold(relation);
  const table = locale === "vi" ? VI_KIN : EN_KIN;
  return table[key] ?? null;
}

export function termConflicts(term: string, viewerRelation: string | null | undefined): boolean {
  if (!relationKey(viewerRelation)) return false;
  const lead = leadingAddressWord(term);
  return lead !== null && !listenerAddressWords(viewerRelation).has(lead);
}

function capFirst(text: string): string {
  if (!text) return text;
  return text.slice(0, 1).toLocaleUpperCase("vi") + text.slice(1);
}

function lowerFirst(text: string): string {
  if (/^I\b/.test(text) || /^I['’]/.test(text)) return text;
  const first = text.slice(0, 1);
  return first.toLocaleLowerCase("vi") + text.slice(1);
}

export function withVocative(term: string | null, body: string): string {
  if (!term) return body;
  if (fold(body).startsWith(fold(term))) return body;
  return `${term}, ${lowerFirst(body)}`;
}

function quoted(quote: string): string {
  return `"${quote}"`;
}

/**
 * `title` is the story's title and `relation` is the teller's relation to the person, as the teller typed it
 * ("cousin", "em họ"). A title is never the writer: "Grandma's lemon tree wrote" is wrong. The relation is not
 * translated, since a Vietnamese kin term needs age and gender the record does not hold.
 */
export function attributeLine(locale: Locale, relation: string | null, title: string | null, quote: string): string {
  const name = title?.trim() || "";
  const kin = relation?.trim() || "";
  if (locale === "vi") {
    if (name && kin) return `Trong "${name}", người ${kin} viết: ${quoted(quote)}`;
    if (kin) return `Người ${kin} viết: ${quoted(quote)}`;
    if (name) return `Trong "${name}": ${quoted(quote)}`;
    return `Một ghi chú trong gia đình ghi: ${quoted(quote)}`;
  }
  const teller = kin ? `${/^[aeiou]/i.test(kin) ? "an" : "a"} ${kin}` : "";
  if (name && teller) return `In "${name}", ${teller} wrote: ${quoted(quote)}`;
  if (teller) return `${capFirst(teller)} wrote: ${quoted(quote)}`;
  if (name) return `From "${name}": ${quoted(quote)}`;
  return `A family note says: ${quoted(quote)}`;
}

/** Screen text and the only speech candidate. The speech candidate is the quote, or a catalogue frame around the quote. */
export function renderQuote(input: { quote: string; locale: Locale; source: FrameSource | null; vocative: string | null }): { text: string; speakCandidate: string } {
  const source = input.source;
  if (source && !source.authoredBySubject) {
    const text = attributeLine(input.locale, source.relation, source.title, input.quote);
    // Speech names who wrote it, never the document title: a title read aloud is a citation, and it stays on the screen.
    const speakCandidate = source.title ? attributeLine(input.locale, source.relation, null, input.quote) : text;
    return { text, speakCandidate };
  }
  if (bareDeixisQuote(input.quote)) {
    const date = formatSourceDate(source?.timeFrom ?? null, source?.sourceDateText ?? null, input.locale);
    const kind = source?.sourceKind ?? "letter";
    const lead = deixisFrame(input.locale, kind, date);
    const body = `${lead} ${quoted(input.quote)}`;
    return { text: withVocative(input.vocative, body), speakCandidate: body };
  }
  const lowered = withVocative(input.vocative, input.quote);
  const text = !input.vocative || lowered.includes(input.quote) ? lowered : `${input.vocative}, ${input.quote}`;
  return { text, speakCandidate: input.quote };
}
