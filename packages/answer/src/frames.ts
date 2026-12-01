import type { Locale } from "./types";
import { deixisFrame } from "./templates";
import { fold } from "./text";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const DEIXIS = /\b(yesterday|today|tomorrow|last week|last month|last year|next week|now|here|this morning|hom qua|hom nay|ngay mai|tuan truoc|thang truoc|nam ngoai|bay gio|o day|sang nay)\b/;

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

/** Kin words that must not be used for a different viewer relation. */
const KIN_BLOCK: Record<string, string[]> = {
  daughter: ["chi", "anh", "em", "co", "di", "chu", "aunt", "uncle", "sister", "brother"],
  son: ["chi", "co", "di", "aunt", "sister"],
  child: ["chi", "anh", "aunt", "uncle", "sister", "brother"],
  sister: ["con", "me", "ba", "mother", "father", "daughter", "son", "em"],
  brother: ["con", "me", "mother", "daughter", "em"],
  mother: ["chi", "anh", "aunt", "sister"],
  aunt: ["con", "me", "chi"],
  grandchild: ["con", "em", "me", "ba", "mother", "father", "daughter", "son", "chi", "anh", "aunt", "uncle", "sister", "brother"],
  cháu: ["con", "em", "me", "ba", "mother", "father", "daughter", "son", "chi", "anh", "aunt", "uncle", "sister", "brother"],
};

const BARE_KIN_TERMS = new Set(["con", "em", "me", "mẹ", "mother", "chi", "chị", "anh", "bà", "daughter", "son", "child"]);

function termAllowedForListener(term: string, viewerRelation: string | null | undefined): boolean {
  const text = term.trim();
  if (!text) return false;
  if (termConflicts(text, viewerRelation)) return false;
  const rel = fold(viewerRelation ?? "");
  const key = fold(text);
  if (rel === "grandchild" || rel === "cháu") {
    return key === "cháu" || key.startsWith("cháu ");
  }
  if (rel === "daughter" || rel === "son" || rel === "child") {
    if (BARE_KIN_TERMS.has(key)) return false;
    if (key.includes("chị bích") || key.includes("chi bich")) return false;
    return true;
  }
  if (rel === "sister" || rel === "brother") {
    if (["con", "me", "mẹ", "mother", "daughter", "son"].includes(key)) return false;
    if (key === "em") return false;
    return true;
  }
  if (!viewerRelation?.trim()) return !BARE_KIN_TERMS.has(key);
  return true;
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
  if (!viewerRelation?.trim()) return false;
  const blocked = KIN_BLOCK[fold(viewerRelation)];
  if (!blocked) return false;
  const tokens = new Set(fold(term).split(/[^\p{L}\p{N}]+/u));
  return blocked.some((word) => tokens.has(word));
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

export function attributeLine(locale: Locale, relation: string | null, title: string | null, quote: string): string {
  const name = title?.trim() || "";
  if (locale === "vi") {
    if (name) return `${name} viết: ${quoted(quote)}`;
    return `Một ghi chú trong gia đình ghi: ${quoted(quote)}`;
  }
  if (name) return `${name} wrote: ${quoted(quote)}`;
  return `A family note says: ${quoted(quote)}`;
}

/** Screen text and the only speech candidate. The speech candidate is the quote, or a catalogue frame around the quote. */
export function renderQuote(input: { quote: string; locale: Locale; source: FrameSource | null; vocative: string | null }): { text: string; speakCandidate: string } {
  const source = input.source;
  if (source && !source.authoredBySubject) {
    const text = attributeLine(input.locale, source.relation, source.title, input.quote);
    return { text, speakCandidate: text };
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
