/**
 * Conversation context for follow-up questions ("what about him?", "and then?", "ông ấy thì sao?").
 *
 * Earlier turns are context, never evidence. They may shape what is retrieved and how the planner reads the
 * question; every factual line still cites a unit in this turn's pack (invariant 4). Only turns committed under the
 * current policy epoch are used, so text from evidence that has since been hidden never reaches the planner.
 */
import { isOpenInvitation } from "./safety";
import { fold } from "./text";
import type { Locale } from "./types";

export type PriorTurn = {
  question: string;
  /** What the listener heard or was shown: utterance texts of an ANSWER or PARTIAL turn. Empty for other outcomes. */
  answer: readonly string[];
  /** The listener spoke over the voice part-way through this answer. The line they stopped on and the rest were not heard. */
  cut?: true;
  /**
   * An older turn of this session, kept as its question only (ADR 0016 session memory): enough to know what was talked
   * about ten turns back without reading its answer again. Never evidence and never carried into another session.
   */
  earlier?: true;
  /** This turn asked the listener which story they meant (outcome CLARIFY); answer holds that question. */
  askedBack?: true;
};

/**
 * What the listener heard of an earlier answer when they spoke over it. Lines are the answer's screen lines by position.
 * Lines up to lastFullLineIndex were heard in full. A cut line was playing and was not heard in full, and nothing from it on was.
 */
export type HeardSpan = {
  turnRequestId: string;
  lastFullLineIndex: number | null;
  cutLineIndex: number | null;
};

/** How many earlier turns the planner sees in full (question and what was heard). */
export const HISTORY_TURNS = 3;
/**
 * Older turns kept as their question only, so a session remembers about ten turns, as a person would remember what was
 * talked about (owner decision 2026-12-22). Questions are short text, so this costs one narrow read, not envelopes.
 */
export const EARLIER_TURNS = 7;
const ANSWER_CHARS = 280;
/** Longest reply read as a choice between the stories just offered. Vietnamese counts syllables, so it runs longer. */
const CHOICE_WORDS = 9;

/** Openers and phrases that continue the previous turn on their own ("And then?", "After that, ..."). Folded English. */
const EN_CONTINUE = /^(and|then|so|but|also|ok so|okay so)\b|\b(after that|before that|what about|how about|and then|what then|then what|what else|who else|where else|anything else|tell me more|more about that|why not|how come|what happened next|go on|keep going|continue|tell me another|elaborate|more details)\b|^(why|really|how)$/;
/** Vietnamese is matched with its diacritics: folded, "còn" (and) is "con" (child) and "họ" (they) is "hồ" (lake). */
const VI_CONTINUE = /^(còn|rồi|thế|vậy)(?=\s|$)|(^|\s)(rồi sau đó|sau đó|trước đó|thì sao|thế còn|kể thêm|kể tiếp|nói thêm|còn gì nữa|tại sao vậy|vì sao vậy|sao vậy|sao nữa|tiếp đi|nói tiếp|còn nữa không|xong rồi sao)(?=\s|$)/u;

/**
 * A bare request for more on the topic just answered ("what else?", "tell me more", "còn gì nữa không?"). When the
 * stories hold nothing further, the listener hears that they say no more about it, not that they never mention it (C-G20).
 */
/** Fillers and vocatives around a bare request for more (folded). */
const MORE_EDGE = "(um|uh|ok|okay|so|and|well|oh|da|vay|the|grandma|grandpa|gran|granny|nana|nan|mum|mom|dad|papa|mama|ba|ong|me|bo|cha|ma|noi|ngoai|ba oi|ong oi|me oi|bo oi|noi oi|ngoai oi|oi|a|nhe|nha|please)";
const MORE_CORE = new RegExp(
  "^(" +
    [
      "what else", "anything else", "is there anything else", "is there more", "anything more", "more", "more please",
      "(can|could|would|will) you tell me more", "tell me more( about (that|it|this|those|these))?",
      "go on", "keep going", "and then", "then what( happened)?", "what happened next", "what happened after that",
      "continue", "more about that",
      "con gi nua( khong)?", "con gi khac( khong)?", "con nua khong", "ke them( di| nua| nua di)?", "ke tiep( di)?",
      "roi sao( nua)?", "roi sau do( thi sao)?", "sau do thi sao", "tiep di", "noi tiep( di)?", "noi them( di)?",
    ].join("|") +
    ")$",
);

/**
 * A bare request for more on the topic just answered ("what else?", "tell me more, grandma", "bà kể thêm đi",
 * "ke them di"). When the stories hold nothing further, the listener hears that they say no more about it, not that
 * they never mention it (C-G20). Folded, so ASR output without marks matches too; fillers and vocatives at either end
 * are allowed (audit 2026-12-09 B3).
 */
export function isMoreRequest(text: string): boolean {
  let words = fold(text).replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const edge = new RegExp(`^${MORE_EDGE}$`);
  const edgePair = new RegExp(`^${MORE_EDGE} ${MORE_EDGE}$`);
  for (let changed = true; changed && words.length > 1; ) {
    changed = false;
    if (words.length > 2 && edgePair.test(words.slice(0, 2).join(" ")) && !MORE_CORE.test(words.join(" "))) {
      words = words.slice(2);
      changed = true;
    } else if (edge.test(words[0]!) && !MORE_CORE.test(words.join(" "))) {
      words = words.slice(1);
      changed = true;
    } else if (edge.test(words[words.length - 1]!) && !MORE_CORE.test(words.join(" "))) {
      words = words.slice(0, -1);
      changed = true;
    }
  }
  return words.length > 0 && MORE_CORE.test(words.join(" "));
}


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

export function isContextDependent(text: string, locale: Locale, history?: readonly PriorTurn[]): boolean {
  const folded = fold(text).replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!folded) return false;
  const last = history?.at(-1);
  if (last?.cut === true) return true;
  // "The first one", "Huế", "cả hai" after being asked which story: a short reply is the choice. A longer one that
  // stands alone is a new question and is read by the rules below.
  if (last?.askedBack && folded.split(" ").length <= CHOICE_WORDS) return true;
  const named = namesSomeone(text);
  // English questions often carry Vietnamese names ("Thu Hà"), so the rules follow the turn locale, and Vietnamese
  // rules also run on any text with Vietnamese letters.
  if (locale === "vi" || /[^\x00-\x7f]/.test(text)) {
    const lower = text.normalize("NFC").toLocaleLowerCase("vi").replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
    if (VI_CONTINUE.test(lower) || VI_DEIXIS.test(lower)) return true;
    // A pronoun still points back when the question also names a place ("Cô ấy sinh ở Melbourne năm nào?").
    if (VI_PRONOUN.test(lower)) return true;
    if (locale === "vi") return false;
  }
  if (EN_CONTINUE.test(folded) || EN_DEIXIS.test(folded) || EN_IT.test(folded)) return true;
  // A pronoun still points back when the question also names a place ("When was she born in Houston?").
  if (EN_PRONOUN.test(folded) || (!named && /\bthere\b/.test(folded))) return true;
  return false;
}

/**
 * The topic of the conversation so far: the last question with a topic of its own. A chain of "and then?" turns
 * resolves to the topic before it. A turn that asked for any story ("tell me a story", "another one") has no topic in
 * its question, so the story it got stands for the topic (audit 2026-12-09 B4).
 */
function anchorText(history: readonly PriorTurn[], locale: Locale): string | null {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const turn = history[index];
    if (!turn) continue;
    // The offered stories are the topic of a choice between them, with the question they were offered for.
    if (turn.askedBack && index === history.length - 1) return `${turn.question} ${clip(turn.answer.join(" "), ANSWER_CHARS)}`;
    if (isMoreRequest(turn.question) || isContextDependent(turn.question, locale)) continue;
    if (isOpenInvitation(turn.question)) {
      if (turn.answer.length > 0) return clip(turn.answer.join(" "), ANSWER_CHARS);
      continue;
    }
    return turn.question;
  }
  return history[history.length - 1]?.question ?? null;
}

/** The anchor topic for a follow-up, without the follow-up itself (used as the relevance topic for "tell me more"). */
export function anchorTopic(history: readonly PriorTurn[], locale: Locale): string {
  return anchorText(history, locale) ?? "";
}

/**
 * Text used for lexical and vector retrieval. A dependent question borrows the topic of the previous question so
 * "what about him?" finds the person the listener was just asking about. Independent questions are unchanged.
 */
export function retrievalText(text: string, history: readonly PriorTurn[], locale: Locale): string {
  if (history.length === 0 || !isContextDependent(text, locale, history)) return text;
  const anchor = anchorText(history, locale);
  return anchor ? `${anchor} ${text}` : text;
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
  const recent = history.filter((turn) => !turn.earlier).slice(-HISTORY_TURNS);
  const earlier = history.filter((turn) => turn.earlier).slice(-EARLIER_TURNS);
  if (recent.length === 0) return "";
  const turns = recent
    .map((turn, index) => {
      const heard = turn.answer.length > 0 ? clip(turn.answer.join(" "), ANSWER_CHARS) : turn.cut ? "(nothing from this answer was heard in full)" : "(no answer from the saved memories)";
      const said = turn.cut ? `${heard}\n[cut off by the listener: the rest of this answer was not heard]` : heard;
      return `${fenceContext(`asked-${index + 1}`, clip(turn.question, 200))}\n${fenceContext(`said-${index + 1}`, said)}`;
    })
    .join("\n");
  const asked = earlier.length > 0 ? fenceContext("asked-earlier", earlier.map((turn) => `- ${clip(turn.question, 120)}`).join("\n")) : "";
  return [
    "Conversation so far, oldest first. This is context, not evidence.",
    "Use it only to understand what the new question refers to (he, she, that, then, there, why).",
    "Never cite it and never repeat a sentence already said; every proposition must still quote a Unit below.",
    ...(asked ? ["Asked earlier in this conversation (questions only):", asked, "Most recent turns:"] : []),
    turns,
  ].join("\n");
}

export type PriorTurnRow = { request_id?: string | null; input_text: string | null; output_envelope: unknown };

/**
 * Reads earlier committed turns into context. Malformed rows are skipped. When heard is given, the row whose request
 * id it names is read as the listener heard it: only the lines before the cut, and the cut flagged. The caller
 * checks that this row is the immediately previous turn before passing heard.
 */
export function priorTurnsFrom(rows: readonly PriorTurnRow[], heard?: HeardSpan | null): PriorTurn[] {
  const out: PriorTurn[] = [];
  for (const row of rows) {
    const question = row.input_text?.trim();
    if (!question) continue;
    // Spoken over or not, the choices stay on screen, and talking over them is usually the answer.
    const asked = clarifyText(row.output_envelope);
    if (asked) {
      out.push({ question, answer: [asked], askedBack: true });
      continue;
    }
    if (heard && row.request_id != null && row.request_id === heard.turnRequestId) {
      out.push({ question, ...heardAnswer(row.output_envelope, heard) });
      continue;
    }
    out.push({ question, answer: shownAnswer(row.output_envelope) });
  }
  return out;
}

function envelopeOf(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  return (record.envelope && typeof record.envelope === "object" ? record.envelope : record) as Record<string, unknown>;
}

/** The outcome of a stored turn, or null when the row is malformed. */
export function outcomeOf(row: PriorTurnRow | undefined): string | null {
  const outcome = envelopeOf(row?.output_envelope)?.outcome;
  return typeof outcome === "string" ? outcome : null;
}

/** The question the last turn asked back (outcome CLARIFY), or null when it did not ask one. */
export function askedBackText(row: PriorTurnRow | undefined): string | null {
  return clarifyText(row?.output_envelope);
}

/** The question the last turn asked back and the choices it offered, in order, or null when it did not ask one. */
export function offeredChoices(row: PriorTurnRow | undefined): { offer: string; choices: string[] } | null {
  const offer = askedBackText(row);
  const stored = (row?.output_envelope as { suggestions?: unknown } | null | undefined)?.suggestions;
  if (!offer || !Array.isArray(stored)) return null;
  const choices = stored.map((item) => (item as { text?: unknown } | null)?.text).filter((text): text is string => typeof text === "string" && text !== "");
  return choices.length >= 2 ? { offer, choices } : null;
}

function clarifyText(raw: unknown): string | null {
  const envelope = envelopeOf(raw);
  if (envelope?.outcome !== "CLARIFY" || !Array.isArray(envelope.utterances)) return null;
  const text = (envelope.utterances[0] as Record<string, unknown> | undefined)?.text;
  return typeof text === "string" && text ? text : null;
}

/** The envelope's envelope record, or null when the outcome was not an answer the listener was shown. */
function answerEnvelope(raw: unknown): { utterances: unknown[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const envelope = (record.envelope && typeof record.envelope === "object" ? record.envelope : record) as Record<string, unknown>;
  // A played original (ORIGINAL_PLAYBACK) was told too: its spoken lines and its clip (audit 2026-12-09 B5).
  if (envelope.outcome !== "ANSWER" && envelope.outcome !== "PARTIAL" && envelope.outcome !== "ORIGINAL_PLAYBACK") return null;
  const utterances = Array.isArray(envelope.utterances) ? [...envelope.utterances] : [];
  const played = envelope.originalClip as Record<string, unknown> | undefined;
  if (played && typeof played.segmentId === "string") utterances.push({ kind: "DIRECT", text: "", evidence: [{ segmentId: played.segmentId }] });
  return { utterances };
}

/** Grounded utterances already spoken/shown in earlier turns of this session (for multi-turn anti-repetition). */
export function priorSpokenQuotes(history: readonly PriorTurn[]): string[] {
  return history.flatMap((turn) => turn.answer).filter((line) => line.trim().length > 0);
}

/**
 * Distinct evidence segmentIds already heard/shown in earlier committed turns of this session.
 * When `heard` is present for the immediately preceding cut turn, only segments from lines heard in full are included.
 */
export function priorSegmentIdsFrom(rows: readonly PriorTurnRow[], heard?: HeardSpan | null): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const envelope = answerEnvelope(row.output_envelope);
    if (!envelope) continue;
    const isCutRow = Boolean(heard && row.request_id != null && row.request_id === heard.turnRequestId);
    const maxIndex = isCutRow
      ? Math.min(heard!.lastFullLineIndex ?? -1, envelope.utterances.length - 1)
      : envelope.utterances.length - 1;
    for (let i = 0; i <= maxIndex; i += 1) {
      const item = envelope.utterances[i];
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (typeof record.kind !== "string" || !isGrounded(record.kind)) continue;
      if (!Array.isArray(record.evidence)) continue;
      for (const ref of record.evidence) {
        if (!ref || typeof ref !== "object") continue;
        const segId = (ref as Record<string, unknown>).segmentId;
        if (typeof segId === "string" && segId.length > 0) seen.add(segId);
      }
    }
  }
  return [...seen];
}

/** What was heard of one segment: `whole` when a reference has no character span, else the heard character ranges. */
export type ToldSpans = Map<string, { whole: boolean; ranges: Array<[number, number]> }>;

/**
 * Like priorSegmentIdsFrom, but keeps the heard character ranges of each segment, so one told sentence of a long story
 * does not mark the whole story as told (audit B10). A reference without a span counts as the whole segment.
 */
export function toldSpansFrom(rows: readonly PriorTurnRow[], heard?: HeardSpan | null): ToldSpans {
  const spans: ToldSpans = new Map();
  for (const row of rows) {
    const envelope = answerEnvelope(row.output_envelope);
    if (!envelope) continue;
    const isCutRow = Boolean(heard && row.request_id != null && row.request_id === heard.turnRequestId);
    const maxIndex = isCutRow ? Math.min(heard!.lastFullLineIndex ?? -1, envelope.utterances.length - 1) : envelope.utterances.length - 1;
    for (let i = 0; i <= maxIndex; i += 1) {
      const record = envelope.utterances[i] as Record<string, unknown> | undefined;
      if (!record || typeof record !== "object" || typeof record.kind !== "string" || !isGrounded(record.kind)) continue;
      if (!Array.isArray(record.evidence)) continue;
      for (const ref of record.evidence) {
        if (!ref || typeof ref !== "object") continue;
        const { segmentId, charStart, charEnd } = ref as Record<string, unknown>;
        if (typeof segmentId !== "string" || segmentId.length === 0) continue;
        const entry = spans.get(segmentId) ?? { whole: false, ranges: [] };
        if (typeof charStart === "number" && typeof charEnd === "number" && charEnd > charStart) entry.ranges.push([charStart, charEnd]);
        else entry.whole = true;
        spans.set(segmentId, entry);
      }
    }
  }
  return spans;
}

/** Merges what was heard in several sets of turns, keeping every range. */
export function mergeToldSpans(...parts: ToldSpans[]): ToldSpans {
  const out: ToldSpans = new Map();
  for (const part of parts) {
    for (const [segmentId, entry] of part) {
      const have = out.get(segmentId) ?? { whole: false, ranges: [] };
      have.whole = have.whole || entry.whole;
      have.ranges.push(...entry.ranges);
      out.set(segmentId, have);
    }
  }
  return out;
}

/** A segment counts as told when a reference had no span, or the heard ranges cover at least this share of its text. */
export const TOLD_COVERAGE = 0.5;

/** Segment ids that are substantially told: every one of them is dropped from "another story" and "tell me more". */
export function toldSegmentIds(spans: ToldSpans, units: ReadonlyArray<{ segmentId: string; text: string }>): Set<string> {
  const told = new Set<string>();
  for (const [segmentId, entry] of spans) {
    if (entry.whole) {
      told.add(segmentId);
      continue;
    }
    const length = Math.max(0, ...units.filter((unit) => unit.segmentId === segmentId).map((unit) => unit.text.length));
    // A segment that is not in this pack cannot be offered anyway, so it is kept in the set.
    if (length === 0) {
      told.add(segmentId);
      continue;
    }
    const merged = [...entry.ranges].sort((x, y) => x[0] - y[0]).reduce<Array<[number, number]>>((out, [from, to]) => {
      const last = out[out.length - 1];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else out.push([from, to]);
      return out;
    }, []);
    const covered = merged.reduce((sum, [from, to]) => sum + Math.min(to, length) - Math.min(from, length), 0);
    if (covered / length >= TOLD_COVERAGE) told.add(segmentId);
  }
  return told;
}

/** Each utterance as a screen line, in envelope order. Positions match the line indexes the room reports. */
function screenLines(raw: unknown): { kind: string; text: string }[] | null {
  const envelope = answerEnvelope(raw);
  if (!envelope) return null;
  const lines: { kind: string; text: string }[] = [];
  for (const item of envelope.utterances) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    lines.push({ kind: typeof record.kind === "string" ? record.kind : "", text: typeof record.text === "string" ? record.text : "" });
  }
  return lines;
}

function isGrounded(kind: string): boolean {
  return kind === "DIRECT" || kind === "CORROBORATED";
}

function shownAnswer(raw: unknown): string[] {
  return (screenLines(raw) ?? []).filter((line) => isGrounded(line.kind) && line.text !== "").map((line) => line.text);
}

/**
 * The answer as the listener heard it. Lines through lastFullLineIndex are heard; everything from the cut on is
 * excluded. A heard index past the end of the answer is clamped, so the listener is never credited with more lines.
 */
function heardAnswer(raw: unknown, heard: HeardSpan): Pick<PriorTurn, "answer" | "cut"> {
  const lines = screenLines(raw);
  if (!lines) return { answer: [] };
  const cut = heard.cutLineIndex !== null;
  const last = Math.min(heard.lastFullLineIndex ?? -1, lines.length - 1);
  const answer = lines
    .slice(0, last + 1)
    .filter((line) => isGrounded(line.kind) && line.text !== "")
    .map((line) => line.text);
  return cut ? { answer, cut: true } : { answer };
}
