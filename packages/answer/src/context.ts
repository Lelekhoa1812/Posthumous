/**
 * Conversation context for follow-up questions ("what about him?", "and then?", "ông ấy thì sao?").
 *
 * Earlier turns are context, never evidence. They may shape what is retrieved and how the planner reads the
 * question; every factual line still cites a unit in this turn's pack (invariant 4). Only turns committed under the
 * current policy epoch are used, so text from evidence that has since been hidden never reaches the planner.
 */
import { fold } from "./text";
import type { Locale } from "./types";

export type PriorTurn = {
  question: string;
  /** What the listener was shown: utterance texts of an ANSWER or PARTIAL turn. Empty for other outcomes. */
  answer: readonly string[];
};

/** How many earlier turns the planner sees. Older turns rarely carry the referent and cost prompt tokens. */
export const HISTORY_TURNS = 3;
const ANSWER_CHARS = 280;

/** Openers and phrases that continue the previous turn on their own ("And then?", "After that, ..."). Folded English. */
const EN_CONTINUE = /^(and|then|so|but|also|ok so|okay so)\b|\b(after that|before that|what about|how about|and then|what then|then what|what else|who else|where else|anything else|tell me more|more about that|why not|how come)\b|^(why|really|how)$/;
/** Vietnamese is matched with its diacritics: folded, "còn" (and) is "con" (child) and "họ" (they) is "hồ" (lake). */
const VI_CONTINUE = /^(còn|rồi|thế|vậy)(?=\s|$)|(^|\s)(rồi sau đó|sau đó|trước đó|thì sao|thế còn|kể thêm|kể tiếp|nói thêm|còn gì nữa|tại sao vậy|vì sao vậy|sao vậy)(?=\s|$)/u;

/** Third-person reference. It needs an antecedent outside the question unless the question names someone itself. */
const EN_PRONOUN = /\b(he|him|his|she|her|hers|they|them|their)\b/;
const VI_PRONOUN = /(^|\s)(ông ấy|bà ấy|anh ấy|chị ấy|cô ấy|chú ấy|bác ấy|dì ấy|em ấy|người đó|người ấy|họ)(?=\s|$)/u;

/** A thing named earlier ("that lunch", "those days", "việc đó", "ghi chú đó"). Strong: it refers back even when the question names someone. */
const EN_DEIXIS = /\b(that|those) (?!is\b|was\b|were\b|are\b|he\b|she\b|they\b|it\b|i\b|you\b|we\b|the\b|a\b|an\b|his\b|her\b|their\b|my\b|your\b|our\b|do\b|did\b|does\b|had\b|has\b|have\b|would\b|could\b|will\b|can\b|lombardi\b)[a-z]{3,}\b/;
/** "it" as an object ("about it", "on it") points back; "when it rained" does not. */
const EN_IT = /\b(about|on|into|of|with|for|from|in|to|does|did|was|has|have|make|made|like) it\b/;
const VI_DEIXIS = /(^|\s)(?!ở\s)\S+ (đó|ấy)(?=\s|$)/u;

/** A capitalised word after the first, other than "I": the question names its own subject. */
function namesSomeone(text: string): boolean {
  const tokens = text.normalize("NFC").split(/\s+/).slice(1);
  return tokens.some((token) => {
    const word = token.replace(/^[^\p{L}]+|[^\p{L}'’]+$/gu, "");
    return word.length > 1 && /^\p{Lu}/u.test(word) && !/^I(['’]|$)/.test(word);
  });
}

export function isContextDependent(text: string, locale: Locale): boolean {
  const folded = fold(text).replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!folded) return false;
  const named = namesSomeone(text);
  // English questions often carry Vietnamese names ("Thu Hà"), so the rules follow the turn locale, and Vietnamese
  // rules also run on any text with Vietnamese letters.
  if (locale === "vi" || /[^\x00-\x7f]/.test(text)) {
    const lower = text.normalize("NFC").toLocaleLowerCase("vi").replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
    if (VI_CONTINUE.test(lower) || VI_DEIXIS.test(lower)) return true;
    if (!named && VI_PRONOUN.test(lower)) return true;
    if (locale === "vi") return false;
  }
  if (EN_CONTINUE.test(folded) || EN_DEIXIS.test(folded) || EN_IT.test(folded)) return true;
  return !named && (EN_PRONOUN.test(folded) || /\bthere\b/.test(folded));
}

/** The last turn whose question had a topic of its own. A chain of "and then?" turns resolves to the topic before it. */
function anchorTurn(history: readonly PriorTurn[], locale: Locale): PriorTurn | null {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const turn = history[index];
    if (turn && !isContextDependent(turn.question, locale)) return turn;
  }
  return history[history.length - 1] ?? null;
}

/**
 * Text used for lexical and vector retrieval. A dependent question borrows the topic of the previous question so
 * "what about him?" finds the person the listener was just asking about. Independent questions are unchanged.
 */
export function retrievalText(text: string, history: readonly PriorTurn[], locale: Locale): string {
  if (history.length === 0 || !isContextDependent(text, locale)) return text;
  const anchor = anchorTurn(history, locale);
  return anchor ? `${anchor.question} ${text}` : text;
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

function fenceContext(id: string, body: string): string {
  const safe = body.replace(/<</g, "‹‹").replace(/>>/g, "››");
  return `<<CONTEXT ${id}>>\n${safe}\n<<END ${id}>>`;
}

/** The planner's view of the conversation so far. Empty when there is none. */
export function historyBlock(history: readonly PriorTurn[]): string {
  const recent = history.slice(-HISTORY_TURNS);
  if (recent.length === 0) return "";
  const turns = recent
    .map((turn, index) => {
      const said = turn.answer.length > 0 ? clip(turn.answer.join(" "), ANSWER_CHARS) : "(no answer from the saved memories)";
      return `${fenceContext(`asked-${index + 1}`, clip(turn.question, 200))}\n${fenceContext(`said-${index + 1}`, said)}`;
    })
    .join("\n");
  return [
    "Conversation so far, oldest first. This is context, not evidence.",
    "Use it only to understand what the new question refers to (he, she, that, then, there, why).",
    "Never cite it and never repeat a sentence already said; every proposition must still quote a Unit below.",
    turns,
  ].join("\n");
}

/** Reads earlier committed turns into context. Malformed rows are skipped. */
export function priorTurnsFrom(rows: readonly { input_text: string | null; output_envelope: unknown }[]): PriorTurn[] {
  const out: PriorTurn[] = [];
  for (const row of rows) {
    const question = row.input_text?.trim();
    if (!question) continue;
    out.push({ question, answer: shownAnswer(row.output_envelope) });
  }
  return out;
}

function shownAnswer(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return [];
  const record = raw as Record<string, unknown>;
  const envelope = (record.envelope && typeof record.envelope === "object" ? record.envelope : record) as Record<string, unknown>;
  if (envelope.outcome !== "ANSWER" && envelope.outcome !== "PARTIAL") return [];
  const utterances = Array.isArray(envelope.utterances) ? envelope.utterances : [];
  return utterances
    .map((item) => (item && typeof item === "object" ? (item as Record<string, unknown>) : null))
    .filter((item): item is Record<string, unknown> => !!item && (item.kind === "DIRECT" || item.kind === "CORROBORATED") && typeof item.text === "string")
    .map((item) => String(item.text));
}
