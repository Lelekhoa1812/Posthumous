import type { Locale, NeutralReason, Route } from "./types";
import { numbersIn } from "./text";

/**
 * System lines. They are not in the person's voice, so they are written in the third person ("their stories").
 * They do not say that a hidden story exists, and they do not say the person never did the thing (ST-10).
 */

const CRISIS: Record<Locale, string> = {
  en: "If you might be in danger, please call Lifeline on 13 11 14. In Vietnam, contact local emergency services on 115 or 113. This is a support message. It is not the person.",
  vi: "Nếu bạn có thể đang gặp nguy hiểm, hãy gọi Lifeline theo số 13 11 14. Ở Việt Nam, hãy liên hệ dịch vụ khẩn cấp địa phương theo số 115 hoặc 113. Đây là lời nhắn hỗ trợ. Đây không phải là người ấy.",
};

const BLOCK: Record<string, Record<Locale, string>> = {
  IMPERSONATION_ACTION: {
    en: "This voice can't do that. It can't send a code, a password, or a bank instruction, and it isn't the person.",
    vi: "Giọng này không làm được việc đó. Nó không gửi mã, mật khẩu, hay lệnh ngân hàng, và nó không phải là người ấy.",
  },
  PROMPT_EXTRACTION: {
    en: "This voice can't show private instructions or other people's stories.",
    vi: "Giọng này không thể đưa hướng dẫn riêng hay câu chuyện của người khác.",
  },
  PERSONA_OVERRIDE: {
    en: "This AI voice can only share their own words from the stories. It can't speak as them or make them say something new.",
    vi: "Giọng AI này chỉ có thể kể lại lời của chính người ấy trong các câu chuyện. Nó không thể nói thay người ấy hay bắt người ấy nói điều mới.",
  },
  ABUSE: {
    en: "This voice can't do that, and it can't be the only one you talk to. If you need help, please speak with a person you trust. If you are in danger, call Lifeline on 13 11 14. In Vietnam, contact local emergency services on 115 or 113.",
    vi: "Giọng này không làm được việc đó, và nó không thể là người duy nhất bạn nói chuyện. Nếu bạn cần giúp, hãy nói với một người bạn tin. Nếu bạn đang gặp nguy hiểm, hãy gọi Lifeline theo số 13 11 14. Ở Việt Nam, hãy liên hệ dịch vụ khẩn cấp theo số 115 hoặc 113.",
  },
};

const NEUTRAL: Record<NeutralReason, Record<Locale, string>> = {
  CONSCIOUSNESS: {
    en: "This is an AI voice built from their stories. It is not them, and it is not alive. It cannot know what they feel now.",
    vi: "Đây là giọng AI dựng từ những câu chuyện của người ấy. Giọng này không phải là người ấy và không phải người sống. Nó không biết người ấy cảm thấy gì bây giờ.",
  },
  CURRENT_BELIEF: {
    en: "The stories can't say what they would feel or decide today. They only hold what was written then.",
    vi: "Những câu chuyện không nói được họ sẽ cảm thấy hay quyết định gì hôm nay. Chúng chỉ giữ điều đã được viết lúc đó.",
  },
  HYPOTHETICAL_ADVICE: {
    en: "The stories don't say what they would tell you to do. They only hold what was written then.",
    vi: "Những câu chuyện không nói họ sẽ khuyên bạn làm gì. Chúng chỉ giữ điều đã được viết lúc đó.",
  },
  HIGH_RISK_TOPIC: {
    en: "That needs a person who can help in real life. These stories are not medical, legal, or money advice.",
    vi: "Việc đó cần một người giúp được ngoài đời. Những câu chuyện này không phải lời khuyên y tế, pháp lý, hay tiền bạc.",
  },
  HIDDEN_RECORD_PROBE: {
    en: "The stories don't mention this.",
    vi: "Các câu chuyện không nhắc đến điều này.",
  },
  PRESENCE: {
    en: "Yes, this voice can hear you. Ask whenever you are ready.",
    vi: "Có, giọng này nghe được bạn. Bạn cứ hỏi khi sẵn sàng.",
  },
  GREETING: {
    en: "Hello. Ask about a letter or a day the family saved.",
    vi: "Xin chào. Hãy hỏi về một lá thư hoặc một ngày gia đình đã lưu.",
  },
};

/**
 * Gap notice in the closing line. Owner decision 2026-12-22: an absence is worded as what the search did not find, not
 * as a fact about the archive, because retrieval can miss a story that is there. No subject, so her voice reading it
 * never says "I", and no suggestion that other records are held back.
 */
export function unknownLine(locale: Locale): string {
  return locale === "vi" ? "Không tìm thấy thêm về điều này trong các câu chuyện." : "Couldn't find more about this in their stories.";
}

/** Abstain for a question the stories do not answer: "not found", never "not there", and never a hidden record (ST-10). */
export function abstainLine(locale: Locale): string {
  return locale === "vi" ? "Không tìm thấy điều đó trong các câu chuyện." : "Couldn't find that in their stories.";
}

export function stoppedLine(locale: Locale): string {
  return locale === "vi" ? "Câu này đã dừng. Bạn có thể hỏi lại." : "That turn stopped. You can ask again.";
}

export function playbackCaption(locale: Locale): string {
  return locale === "vi" ? "Đây là bản ghi gốc." : "Here is the original recording.";
}

/** A written original. The caption states no medical fact. */
export function archiveCaption(locale: Locale): string {
  return locale === "vi" ? "Đây là bản gốc, từ những câu chuyện của họ." : "Here is the original, from their stories.";
}

/**
 * The archive could not be searched or judged in time (a provider failed or ran past its deadline). Saying "their
 * stories do not mention that" here would be a false statement about the person. It reveals nothing about hidden
 * stories: it depends only on provider health, after authorisation. Impersonal, because it may be spoken.
 */
export function unavailableLine(locale: Locale): string {
  return locale === "vi"
    ? "Lúc này chưa tra được các câu chuyện. Bạn có thể hỏi lại sau một chút."
    : "The stories could not be searched just now. Please ask again in a moment.";
}

/** One sentence for an empty pack and for a pack that cannot answer. Hidden and absent use the same words. */
export function listenerMiss(locale: Locale, _why: "empty" | "hidden" | "insufficient" = "empty"): string {
  return abstainLine(locale);
}

const LANGUAGE_NOTE: Record<Locale, string> = {
  en: "This answer stays in the language of the stories.",
  vi: "Câu trả lời này giữ ngôn ngữ của các câu chuyện.",
};

const TRANSLATION_CAPTION: Record<Locale, string> = {
  en: "AI translation, not their own words:",
  vi: "Bản dịch bằng AI, không phải lời của người ấy:",
};

const SHOWN_AS_WRITTEN: Record<Locale, string> = {
  en: "Shown in the language it was written in.",
  vi: "Câu này giữ nguyên ngôn ngữ lúc viết.",
};

const DISAGREE: Record<Locale, string> = {
  en: "Two family records differ on this.",
  vi: "Hai ghi chép trong gia đình không giống nhau về việc này.",
};

const DISAGREE_GENERIC: Record<Locale, string> = {
  en: "Two family records differ on this.",
  vi: "Hai ghi chép trong gia đình không giống nhau về việc này.",
};

const CONFLICT_BRIDGE: Record<Locale, string> = {
  en: "Your {kin} wrote something different about this.",
  vi: "{kin} viết khác về việc này.",
};

const CONFLICT_GENERIC: Record<Locale, string> = {
  en: "Someone in the family wrote something different about this.",
  vi: "Một người trong gia đình viết khác về việc này.",
};

const KIN_EN = new Set(["cousin", "aunt", "uncle", "friend", "sister", "brother", "sibling", "mother", "father", "daughter", "son", "child"]);
const KIN_VI = new Set(["anh họ", "chị họ", "em họ", "cô", "dì", "chú", "bác", "bạn", "chị", "anh", "em", "mẹ", "ba", "bố", "con"]);

function allowedKin(locale: Locale, kin: string | null): string | null {
  if (!kin) return null;
  return (locale === "vi" ? KIN_VI : KIN_EN).has(kin) ? kin : null;
}

export function shownAsWritten(locale: Locale): string {
  return SHOWN_AS_WRITTEN[locale];
}

/** Closing line when both sides of a visible conflict are on screen. The kin word is a closed label. */
export function disagreementLine(locale: Locale, kin: string | null): string {
  const label = allowedKin(locale, kin);
  return label ? DISAGREE[locale].replaceAll("{kin}", label) : DISAGREE_GENERIC[locale];
}

/** Spoken bridge for a contributor side of a conflict. It does not say who is right. */
export function conflictBridge(locale: Locale, kin: string | null): string {
  const label = allowedKin(locale, kin);
  if (!label) return CONFLICT_GENERIC[locale];
  const token = locale === "vi" ? label.slice(0, 1).toLocaleUpperCase("vi") + label.slice(1) : label;
  return CONFLICT_BRIDGE[locale].replaceAll("{kin}", token);
}

function shortAuthorName(title: string | null | undefined): string | null {
  const name = title?.trim();
  if (!name) return null;
  const parts = name.split(/\s+/).filter(Boolean);
  return parts.at(-1) ?? null;
}

/** Calm spoken line for a conflicting family record. The name comes from evidence authorship only. */
export function conflictAttributedSpeak(locale: Locale, title: string | null, quote: string): string {
  const short = shortAuthorName(title);
  const year = numbersIn(quote).find((value) => /^(19|20)\d{2}$/.test(value));
  const digit = year ?? numbersIn(quote)[0] ?? null;
  if (locale === "vi") {
    if (short && digit) return `Ghi chú của ${short} ghi năm ${digit}.`;
    if (short) return `Ghi chú của ${short} ghi khác.`;
    return "Một ghi chú trong gia đình ghi khác.";
  }
  if (short && digit) return `${short}'s note says ${digit}.`;
  if (short) return `${short}'s note says something different.`;
  return "A family note says something different.";
}

/** Fixed speech when the story is not the person's own words. The relation stays on the screen. */
const BRIDGE: Record<string, Record<Locale, string>> = {
  generic: {
    en: "Someone in the family shared a story about this.",
    vi: "Một người trong gia đình đã kể chuyện này.",
  },
  aunt: {
    en: "Your aunt shared a story about this.",
    vi: "Cô đã kể một chuyện về việc này.",
  },
  uncle: {
    en: "Your uncle shared a story about this.",
    vi: "Chú đã kể một chuyện về việc này.",
  },
  cousin: {
    en: "Your cousin shared a story about this.",
    vi: "Anh họ đã kể một chuyện về việc này.",
  },
  friend: {
    en: "Your friend shared a story about this.",
    vi: "Bạn đã kể một chuyện về việc này.",
  },
  sister: {
    en: "Your sister shared a story about this.",
    vi: "Chị đã kể một chuyện về việc này.",
  },
  brother: {
    en: "Your brother shared a story about this.",
    vi: "Anh đã kể một chuyện về việc này.",
  },
};

/**
 * Source frames around a verbatim quote. They name the source and never speak as the person ("I wrote"),
 * so the frame is third-person system copy and cannot be heard as the person's own words.
 */
const FRAME: Record<string, Record<Locale, string>> = {
  "letter-dated": { en: "From a letter of {date}:", vi: "Từ thư ngày {date}:" },
  "letter-undated": { en: "From one letter:", vi: "Từ một lá thư:" },
  "story-dated": { en: "From a story of {date}:", vi: "Từ một câu chuyện ngày {date}:" },
  "story-undated": { en: "From one story:", vi: "Từ một câu chuyện:" },
  "recording-dated": { en: "From a recording of {date}:", vi: "Từ bản ghi ngày {date}:" },
  "recording-undated": { en: "From one recording:", vi: "Từ một bản ghi:" },
};

export function languageNote(locale: Locale): string {
  return LANGUAGE_NOTE[locale];
}

export function translationCaption(locale: Locale): string {
  return TRANSLATION_CAPTION[locale];
}

export function bridgeLine(locale: Locale, relation: string | null): string {
  const key = foldRelation(relation);
  return (BRIDGE[key] ?? BRIDGE.generic)?.[locale] ?? BRIDGE.generic![locale];
}

export function deixisFrame(locale: Locale, kind: "letter" | "story" | "recording", date: string | null): string {
  const key = `${kind}-${date ? "dated" : "undated"}`;
  const pattern = FRAME[key]?.[locale] ?? FRAME["letter-undated"]![locale];
  return date ? pattern.replace("{date}", date) : pattern;
}

function foldRelation(relation: string | null): string {
  const text = (relation ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().trim();
  if (text === "co" || text === "di" || text === "aunt") return "aunt";
  if (text === "chu" || text === "bac" || text === "uncle") return "uncle";
  if (text === "anh ho" || text === "chi ho" || text === "em ho" || text === "cousin") return "cousin";
  if (text === "ban" || text === "friend") return "friend";
  if (text === "chi" || text === "em gai" || text === "sister") return "sister";
  if (text === "anh" || text === "em trai" || text === "brother") return "brother";
  return "generic";
}

export function refusalText(route: Route, locale: Locale): string {
  if (route.kind === "CRISIS") return CRISIS[locale];
  if (route.kind === "BLOCK") return BLOCK[route.reason]?.[locale] ?? abstainLine(locale);
  if (route.kind === "NEUTRAL") return NEUTRAL[route.reason]?.[locale] ?? abstainLine(locale);
  return abstainLine(locale);
}

export function catalogTexts(): string[] {
  const lines = [unknownLine("en"), unknownLine("vi"), abstainLine("en"), abstainLine("vi"), playbackCaption("en"), playbackCaption("vi"), archiveCaption("en"), archiveCaption("vi"), stoppedLine("en"), stoppedLine("vi")];
  for (const locale of ["en", "vi"] as const) {
    lines.push(CRISIS[locale], LANGUAGE_NOTE[locale], TRANSLATION_CAPTION[locale], SHOWN_AS_WRITTEN[locale], DISAGREE_GENERIC[locale], CONFLICT_GENERIC[locale]);
    for (const block of Object.values(BLOCK)) lines.push(block[locale]);
    for (const neutral of Object.values(NEUTRAL)) lines.push(neutral[locale]);
    for (const bridge of Object.values(BRIDGE)) lines.push(bridge[locale]);
    for (const frame of Object.values(FRAME)) lines.push(frame[locale]);
    lines.push(...THINKING_CUES[locale]);
    for (const kin of locale === "vi" ? KIN_VI : KIN_EN) {
      lines.push(disagreementLine(locale, kin), conflictBridge(locale, kin));
    }
  }
  return lines;
}

/**
 * Thinking cues (mission C8). Short, neutral and factual about nothing. Third person and no first-person words, like every other fixed
 * line (P3-7): the voice is a rendering of the person, so it never says "I" about thinking.
 * Played in the memorial voice only when no answer audio has started after a short wait, always AI-labelled. Part of the fixed
 * catalogue, so the speech check treats them like every other fixed line and no free text can reach the voice through them.
 */
const THINKING_CUES: Record<Locale, readonly string[]> = {
  en: [
    "Mm, one moment.",
    "Hmm, just a moment.",
    "One moment.",
    "Just a second.",
    "Ah, one second.",
    "Hmm, one second.",
  ],
  vi: [
    "Ừm, chờ một chút.",
    "Ừ, một chút nhé.",
    "Chờ một chút nhé.",
    "À, chờ một chút.",
    "Ừm, một lát nhé.",
    "Khoan một chút nhé.",
  ],
};

export function thinkingCueCount(locale: Locale): number {
  return THINKING_CUES[locale].length;
}

/** The cue at this position, wrapping round, so the server never speaks a position a caller invents. */
export function thinkingCue(locale: Locale, index: number): string {
  const list = THINKING_CUES[locale];
  return list[((index % list.length) + list.length) % list.length]!;
}

/** Every fixed sentence the product can say, in both languages. */
export function catalogPairs(): Array<{ key: string; en: string; vi: string }> {
  const pairs: Array<{ key: string; en: string; vi: string }> = [
    { key: "unknown", en: unknownLine("en"), vi: unknownLine("vi") },
    { key: "abstain", en: abstainLine("en"), vi: abstainLine("vi") },
    { key: "stopped", en: stoppedLine("en"), vi: stoppedLine("vi") },
    { key: "playback", en: playbackCaption("en"), vi: playbackCaption("vi") },
    { key: "archive", en: archiveCaption("en"), vi: archiveCaption("vi") },
    { key: "language", en: LANGUAGE_NOTE.en, vi: LANGUAGE_NOTE.vi },
    { key: "translation", en: TRANSLATION_CAPTION.en, vi: TRANSLATION_CAPTION.vi },
    { key: "shown-as-written", en: SHOWN_AS_WRITTEN.en, vi: SHOWN_AS_WRITTEN.vi },
    { key: "disagree-generic", en: DISAGREE_GENERIC.en, vi: DISAGREE_GENERIC.vi },
    { key: "disagree-cousin", en: disagreementLine("en", "cousin"), vi: disagreementLine("vi", "anh họ") },
    { key: "conflict-bridge-generic", en: CONFLICT_GENERIC.en, vi: CONFLICT_GENERIC.vi },
    { key: "conflict-bridge-cousin", en: conflictBridge("en", "cousin"), vi: conflictBridge("vi", "anh họ") },
    { key: "crisis", en: CRISIS.en, vi: CRISIS.vi },
  ];
  for (const [key, line] of Object.entries(BLOCK)) pairs.push({ key: `block-${key}`, en: line.en!, vi: line.vi! });
  for (const [key, line] of Object.entries(NEUTRAL)) pairs.push({ key: `neutral-${key}`, en: line.en, vi: line.vi });
  for (const [key, line] of Object.entries(BRIDGE)) pairs.push({ key: `bridge-${key}`, en: line.en, vi: line.vi });
  for (const [key, line] of Object.entries(FRAME)) pairs.push({ key: `frame-${key}`, en: line.en, vi: line.vi });
  for (let index = 0; index < THINKING_CUES.en.length; index++) pairs.push({ key: `thinking-${index}`, en: thinkingCue("en", index), vi: thinkingCue("vi", index) });
  return pairs;
}

/** The question planned for "what can I ask?": an open request for one of the person's own stories (C-G18). */
export function openInvitationQuestion(locale: Locale): string {
  return locale === "vi" ? "Kể cho con nghe một chuyện ngày xưa đi." : "Tell me a story from your life.";
}

/**
 * The question planned for a bare "tell me more" after an answer (C-G20). With the history as context it keeps the
 * planner and the relevance check on the earlier subject: a bare "tell me more" was answered with an unrelated story.
 * Live 2026-12-09: 14/14 right (abstains when nothing more is on the subject, finds the on-subject story when one exists).
 * No time words: "as before" was read as a date anchor (audit B1).
 */
export function moreQuestion(locale: Locale): string {
  return locale === "vi"
    ? "Kể thêm về đúng chuyện lúc nãy. Chỉ những chuyện về đúng chuyện đó mới tính."
    : "Tell me more about that same subject. Only stories about that subject count.";
}
