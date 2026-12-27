/**
 * False interruptions and backchannels (mission T3 / Voice PR #1). A confirmed barge-in pauses the memorial's voice
 * instead of ending it. If what the listener said turns out to hold no words (a cough, a laugh, a door, or nothing the
 * transcriber could read) or is only a brief English/Vietnamese backchannel ("mm-hm", "yeah", "ừ", "dạ"), the voice
 * resumes where it paused. LiveKit Agents does the same with `resume_false_interruption` (2 s by default); here the
 * decision waits for the transcript, with HOLD_MAX_MS as the cap.
 */

/** Longest the voice stays paused waiting for the transcript. After it, the interruption stands. */
export const HOLD_MAX_MS = 6000;

/** After a confirmed barge-in, the memorial waits this long before speaking again, so it does not
 *  restart into a listener who paused mid-interruption. Vapi's backoffSeconds pattern. */
export const BACKOFF_AFTER_BARGE_MS = 1000;

/** True when a confirmed barge-in happened at `bargeInMs` and `nowMs` is still inside the backoff window. */
export function inBargeInBackoff(bargeInMs: number | null, nowMs: number): boolean {
  if (bargeInMs === null || !Number.isFinite(bargeInMs)) return false;
  // A barge-in time in the future hasn't happened yet; it is not within the backoff window.
  if (bargeInMs > nowMs) return false;
  return nowMs - bargeInMs <= BACKOFF_AFTER_BARGE_MS;
}

/**
 * Tokens that always signal a real interruption or question, never a passive backchannel.
 * Checked across both languages regardless of room locale.
 */
const STOP_OR_QUESTION_TOKENS = new Set([
  "stop",
  "wait",
  "hold",
  "no",
  "nope",
  "nah",
  "but",
  "actually",
  "nevermind",
  "what",
  "why",
  "who",
  "when",
  "where",
  "how",
  "dừng",
  "khoan",
  "đợi",
  "không",
  "nhưng",
  "sao",
  "gì",
  "ai",
  "đâu",
]);

/** Single-word English backchannels (up to 2 words total when combined). */
const EN_SINGLE = new Set([
  "yeah",
  "yes",
  "yep",
  "yup",
  "uh-huh",
  "uh",
  "uhm",
  "um",
  "mm",
  "mmm",
  "mm-hm",
  "mm-hmm",
  "mhm",
  "hmm",
  "hm",
  "right",
  "okay",
  "ok",
  "sure",
  "oh",
  "ah",
  "wow",
  "really",
  "true",
  "nice",
  "cool",
  "alright",
  "understood",
  "gotcha",
  "mhmm",
  "mmhmm",
  "mmhm",
  "aha",
  "ahh",
  "aw",
  "aww",
  "exactly",
  "absolutely",
  "indeed",
  "definitely",
  "totally",
  "lovely",
  "ha",
  "haha",
]);

/**
 * English backchannel phrases of two or three words (including space-separated hyphen forms). They are matched before
 * the stop and question tokens, so a listener's "oh no" or "how sad" over a sad story is an acknowledgement, not a stop.
 * Sources: Vapi's default `acknowledgementPhrases` and the sympathetic replies a memorial conversation draws.
 */
const EN_PHRASES = new Set([
  "i see",
  "got it",
  "uh huh",
  "mm hm",
  "mm hmm",
  "i understand",
  "i hear you",
  "i'm listening",
  "im listening",
  "i'm with you",
  "im with you",
  "i got it",
  "i know",
  "all right",
  "that's right",
  "thats right",
  "that's true",
  "thats true",
  "of course",
  "fair enough",
  "makes sense",
  "oh wow",
  "oh my",
  "oh my god",
  "oh my gosh",
  "oh no",
  "oh dear",
  "oh okay",
  "oh ok",
  "bless her",
  "bless him",
  "how lovely",
  "how sad",
  "that's lovely",
  "thats lovely",
  "that's sad",
  "thats sad",
  "so sad",
]);

/** Single-syllable Vietnamese backchannels (up to 3 syllables total when combined). */
const VI_SINGLE = new Set(["ừ", "ừm", "ừh", "ừa", "ờ", "dạ", "vâng", "ạ", "à", "ồ", "ôi"]);

/** Vietnamese backchannel phrases of two or three syllables, matched before the stop and question tokens. */
const VI_PHRASES = new Set([
  "đúng rồi",
  "vậy à",
  "thế à",
  "hay quá",
  "trời ơi",
  "dạ vâng",
  "vâng ạ",
  "đúng vậy",
  "đúng thế",
  "phải rồi",
  "hiểu rồi",
  "con hiểu",
  "con hiểu rồi",
  "cháu hiểu rồi",
  "em hiểu rồi",
  "biết rồi",
  "con biết rồi",
  "thương quá",
  "tội quá",
  "tội nghiệp",
  "hay ghê",
  "thật à",
  "vậy hả",
  "thế hả",
]);

/** Longest backchannel phrase, in tokens. */
const MAX_PHRASE_TOKENS = 3;
/** Longest utterance that can still be only acknowledgements ("yeah, I hear you"; "dạ, cháu hiểu rồi ạ" is five syllables). */
const MAX_BACKCHANNEL_TOKENS = 5;

function stripNonSpeechEvents(text: string): string {
  return text.normalize("NFC").replace(/\([^)]*\)|\[[^\]]*\]/gu, " ");
}

function tokeniseTranscript(withoutEvents: string): string[] {
  return withoutEvents
    .replace(/[\u2018\u2019\u02bc]/gu, "'")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'-]+/gu, " ")
    .split(/\s+/u)
    .map((token) => token.replace(/^['-]+|['-]+$/gu, ""))
    .filter((token) => token.length > 0);
}

// Unmarked "me" is an English word ("stop me"), so only the marked or unambiguous forms are kin here.
const ADDRESS_KIN = new Set([
  "ba", "bà", "ông", "ong", "mẹ", "bố", "cô", "chú", "bác", "dì", "cha", "má",
  "grandma", "grandpa", "gran", "granny", "nana", "mum", "mom", "mummy", "dad", "daddy", "papa", "mama",
]);

/**
 * Drops a kin word the listener uses to address the voice, at either end ("khoan đã bà", "bà ơi, nói lại đi", "wait,
 * grandma"), so the command lists need not repeat every phrase for every relative. It never empties the utterance.
 */
function withoutAddress(tokens: string[]): string[] {
  // "wait, wait" is "wait": a word said twice in a row counts once.
  let out = tokens.filter((token, i) => i === 0 || token !== tokens[i - 1]);
  if (out.length > 2 && ["dạ", "da", "vâng", "vang"].includes(out[0]!)) out = out.slice(1);
  if (out.length > 2 && ADDRESS_KIN.has(out[0]!) && (out[1] === "ơi" || out[1] === "oi")) out = out.slice(2);
  else if (out.length > 2 && ADDRESS_KIN.has(out[0]!)) out = out.slice(1);
  else if (out.length > 1 && ADDRESS_KIN.has(out[out.length - 1]!)) out = out.slice(0, -1);
  if (out.length > 2 && (out[out.length - 1] === "ơi" || out[out.length - 1] === "oi") && ADDRESS_KIN.has(out[out.length - 2]!)) out = out.slice(0, -2);
  return out;
}

function hasStopOrQuestionToken(tokens: readonly string[]): boolean {
  for (const token of tokens) {
    if (STOP_OR_QUESTION_TOKENS.has(token)) return true;
    for (const part of token.split(/['-]+/u)) {
      if (STOP_OR_QUESTION_TOKENS.has(part)) return true;
    }
  }
  return false;
}

/** Both languages' lists apply in either room: bilingual families mix them ("dạ, okay"). */
function isPhrase(phrase: string): boolean {
  return EN_PHRASES.has(phrase) || VI_PHRASES.has(phrase) || VI_PHRASES_UNMARKED.has(phrase);
}

function isSingle(token: string): boolean {
  return EN_SINGLE.has(token) || VI_SINGLE.has(token);
}

/** True when tokens from `index` on start a known phrase but end before it does ("i hear" of "i hear you"). */
function isPhrasePrefixTail(tokens: readonly string[], index: number): boolean {
  const tail = tokens.slice(index).join(" ");
  if (!tail) return false;
  for (const phrase of [...EN_PHRASES, ...VI_PHRASES]) {
    if (phrase.length > tail.length && phrase.startsWith(`${tail} `)) return true;
  }
  return false;
}

/**
 * Splits tokens into backchannel phrases and single backchannel tokens. Returns the number of tokens left over (content
 * words). With allowPrefixTail, a tail that only starts a known phrase is not counted yet, for live partials.
 */
function contentWordCount(tokens: readonly string[], allowPrefixTail = false): number {
  let contentWords = 0;
  let i = 0;
  while (i < tokens.length) {
    let matched = 0;
    for (let size = Math.min(MAX_PHRASE_TOKENS, tokens.length - i); size >= 2; size -= 1) {
      if (isPhrase(tokens.slice(i, i + size).join(" "))) {
        matched = size;
        break;
      }
    }
    if (matched > 0) {
      i += matched;
      continue;
    }
    if (isSingle(tokens[i]!)) {
      i += 1;
      continue;
    }
    if (allowPrefixTail && isPhrasePrefixTail(tokens, i)) break;
    contentWords += 1;
    i += 1;
  }
  return contentWords;
}

/**
 * Counts words that are not part of known English or Vietnamese backchannel phrases/tokens.
 * Used for live partial transcripts so repeated backchannels or partial multi-word phrases
 * (such as the first syllable of "trời ơi", or "i hear" of "i hear you") do not prematurely confirm an interruption.
 */
function countNonBackchannelWords(tokens: readonly string[], locale?: "en" | "vi"): number {
  void locale;
  return contentWordCount(tokens, true);
}

/** True when the whole utterance is acknowledgements only: known phrases and single tokens, at most five tokens. */
function isPureBackchannelTokens(tokens: readonly string[], locale?: "en" | "vi"): boolean {
  if (tokens.length === 0 || tokens.length > MAX_BACKCHANNEL_TOKENS) return false;
  void locale;
  return contentWordCount(tokens) === 0;
}

/**
 * True when a transcript holds no spoken words: empty, punctuation only, or only bracketed sound events such as
 * "(coughs)" or "[laughter]" that transcribers emit for non-speech audio.
 */
export function isNonSpeechTranscript(text: string): boolean {
  const withoutEvents = stripNonSpeechEvents(text);
  return !/\p{L}/u.test(withoutEvents);
}

/**
 * True when a transcript during a held barge-in should resume playback rather than interrupt the memorial: either
 * non-speech audio (empty, punctuation, bracketed events) or a brief English/Vietnamese backchannel acknowledgement.
 * Strictly returns false when any question mark or stop/question token is present.
 */
export function isBackchannelOrNonSpeech(text: string, locale?: "en" | "vi"): boolean {
  const withoutEvents = stripNonSpeechEvents(text);
  if (withoutEvents.includes("?")) return false;
  if (!/\p{L}/u.test(withoutEvents)) return true;

  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0) return true;
  // A whole acknowledgement phrase wins over a stop or question word inside it ("oh no", "how sad").
  return isPureBackchannelTokens(tokens, locale);
}

/**
 * Fast partial-transcript check for confirming a held barge-in without waiting for end-of-turn commit or
 * `HOLD_MAX_MS`. Returns true as soon as the partial contains a question mark, an explicit English/Vietnamese
 * stop or question token, or at least two non-backchannel content words; returns false for empty text,
 * non-speech events, or pure backchannels.
 */
export function isDecisiveInterruption(text: string, locale?: "en" | "vi"): boolean {
  const withoutEvents = stripNonSpeechEvents(text);
  if (!/\p{L}/u.test(withoutEvents)) return false;

  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0) return false;

  if (withoutEvents.includes("?")) return true;
  if (isPureBackchannelTokens(tokens, locale)) return false;
  if (hasStopOrQuestionToken(tokens)) return true;

  return countNonBackchannelWords(tokens, locale) >= 2;
}

const PAUSE_PREFIX_FILLERS = new Set(["hey", "oh", "um", "uh", "uhm", "ok", "okay", "sorry", "dạ", "ừ", "ừm", "à", "ơi"]);
// "a" is the unmarked "ạ"; as a trailing filler only, so a lone "a" is never a command.
const PAUSE_SUFFIX_FILLERS = new Set(["please", "nhé", "nha", "ạ", "đi", "a"]);

const EN_PAUSE_COMMANDS = new Set([
  "pause for a moment",
  "pause for a second",
  "pause a moment",
  "stop for a moment",
  "stop for a second",
  "stop a moment",
  "wait",
  "wait a second",
  "wait a sec",
  "wait a moment",
  "wait a minute",
  "hold on",
  "hold up",
  "hold on a second",
  "hold on a moment",
  "one second",
  "one sec",
  "one moment",
  "just a second",
  "just a sec",
  "just a moment",
  "hang on",
  "stop",
  "stop talking",
  "pause",
  "give me a second",
  "give me a moment",
  "enough",
  "that's enough",
  "thats enough",
  "that is enough",
  "quiet",
  "be quiet",
  "silence",
  "shh",
  "shush",
  "hush",
  "stop it",
]);

const VI_PAUSE_COMMANDS = new Set([
  "đợi con chút",
  "đợi con một chút",
  "chờ con chút",
  "chờ con một chút",
  "tạm dừng chút",
  "tạm dừng một chút",
  "dừng lại một chút",
  "dừng một chút",
  "khoan",
  "khoan đã",
  "đợi",
  "đợi chút",
  "đợi một chút",
  "đợi tí",
  "đợi xíu",
  "chờ chút",
  "chờ một chút",
  "chờ tí",
  "chờ xíu",
  "dừng",
  "dừng lại",
  "tạm dừng",
  "ngừng lại",
  "thôi",
  "thôi đi",
  "đủ rồi",
  "thôi đủ rồi",
  "im lặng",
]);

const RESUME_PREFIX_FILLERS = new Set([
  "ok",
  "okay",
  "sorry",
  "alright",
  "yes",
  "yeah",
  "sure",
  "please",
  "rồi",
  "ừ",
  "dạ",
  "vâng",
  "à",
]);

const EN_RESUME_COMMANDS = new Set([
  "go ahead",
  "continue",
  "keep going",
  "resume",
  "carry on",
  "go on",
  "keep talking",
  "you can continue",
  "you can go ahead",
  "all right go ahead",
  "all right continue",
]);

const VI_RESUME_COMMANDS = new Set([
  "tiếp đi",
  "nói tiếp",
  "nói tiếp đi",
  "kể tiếp",
  "kể tiếp đi",
  "tiếp tục",
  "tiếp tục đi",
  "tiếp nhé",
  "nói tiếp nhé",
  "kể tiếp nhé",
  "được rồi tiếp đi",
  "được rồi nói tiếp đi",
  "được rồi kể tiếp đi",
]);

/**
 * Pure local pause/stop command classifier (EN + VI).
 * Matches standalone pause requests ("wait", "hold on", "one second", "stop", "khoan đã", "đợi chút", "dừng lại")
 * so TalkRoom can pause playback locally without sending a turn to `ask()` and preserve `resumePcm`.
 * Returns `false` whenever a question mark or additional question content is present.
 */
export function isPauseCommand(text: string, locale?: "en" | "vi"): boolean {
  void locale;
  const withoutEvents = stripNonSpeechEvents(text);
  if (withoutEvents.includes("?")) return false;
  if (!/\p{L}/u.test(withoutEvents)) return false;

  const tokens = withoutAddress(tokeniseTranscript(withoutEvents));
  if (tokens.length === 0 || tokens.length > 6) return false;

  const full = tokens.join(" ");
  if (EN_PAUSE_COMMANDS.has(full) || VI_PAUSE_COMMANDS.has(full)) return true;

  let start = 0;
  let end = tokens.length;
  // "Thanks, stop", "enough, thank you", "cảm ơn, thôi": thanks beside a stop is still a stop (audit 2026-12-09 D7).
  const thanksAt = (from: number): number => {
    const pair = `${tokens[from] ?? ""} ${tokens[from + 1] ?? ""}`;
    if (pair === "thank you" || pair === "cảm ơn" || pair === "cám ơn") return 2;
    return tokens[from] === "thanks" ? 1 : 0;
  };
  if (end - start > 1) start += Math.min(thanksAt(start), end - start - 1);
  if (end - start > 2 && ["thank you", "cảm ơn", "cám ơn"].includes(`${tokens[end - 2]} ${tokens[end - 1]}`)) end -= 2;
  else if (end - start > 1 && tokens[end - 1] === "thanks") end -= 1;
  if (end - start > 1 && PAUSE_PREFIX_FILLERS.has(tokens[start]!)) start += 1;
  if (end - start > 1 && PAUSE_SUFFIX_FILLERS.has(tokens[end - 1]!)) end -= 1;
  const core = withoutAddress(tokens.slice(start, end)).join(" ");
  return EN_PAUSE_COMMANDS.has(core) || VI_PAUSE_COMMANDS.has(core);
}

/**
 * Pure local resume/continue command classifier (EN + VI).
 * Matches standalone resume requests ("okay go ahead", "continue", "tiếp đi", "nói tiếp đi")
 * while playback is locally paused, so TalkRoom resumes preserved PCM/audio without calling `ask()`.
 */
export function isResumeCommand(text: string, locale?: "en" | "vi"): boolean {
  void locale;
  const withoutEvents = stripNonSpeechEvents(text);
  if (withoutEvents.includes("?")) return false;
  if (!/\p{L}/u.test(withoutEvents)) return false;

  const tokens = withoutAddress(tokeniseTranscript(withoutEvents));
  if (tokens.length === 0 || tokens.length > 6) return false;

  const full = tokens.join(" ");
  if (EN_RESUME_COMMANDS.has(full) || VI_RESUME_COMMANDS.has(full)) return true;

  let start = 0;
  let end = tokens.length;
  while (end - start > 1 && RESUME_PREFIX_FILLERS.has(tokens[start]!)) start += 1;
  const withoutPrefix = withoutAddress(tokens.slice(start, end)).join(" ");
  if (EN_RESUME_COMMANDS.has(withoutPrefix) || VI_RESUME_COMMANDS.has(withoutPrefix)) return true;
  if (end - start > 1 && (tokens[end - 1] === "please" || tokens[end - 1] === "nhé" || tokens[end - 1] === "nha" || tokens[end - 1] === "ạ")) {
    end -= 1;
  }
  const core = tokens.slice(start, end).join(" ");
  return EN_RESUME_COMMANDS.has(core) || VI_RESUME_COMMANDS.has(core);
}

/**
 * Repair requests: the listener did not catch the last line ("sorry, what?", "say that again", "nói lại đi").
 * They must replay the last spoken answer, not become a new question, so the grounded answer path never runs for them.
 * Matches a whole short utterance only, so a real question that contains the same word ("what did she cook?") does not.
 */
const EN_REPEAT_REQUESTS = new Set([
  "could you say that again",
  "can you say that again",
  "could you repeat that",
  "can you repeat that",
  "can you go over that once more",
  "could you go over that again",
  "go over that again",
  "say that once more",
  "once more",
  "what did you say",
  "what was that again",
  "what",
  "huh",
  "pardon",
  "sorry",
  "come again",
  "say again",
  "say that again",
  "say it again",
  "repeat that",
  "repeat it",
  "repeat",
  "what was that",
  "sorry what",
  "pardon me",
  "could you repeat",
  "could you repeat that",
  "can you repeat that",
  "can you say that again",
  "i didn't catch that",
  "i did not catch that",
  "i missed that",
]);

const VI_REPEAT_REQUESTS = new Set([
  "nói lại giùm con",
  "nói lại giúp con",
  "nói lại cho con nghe",
  "nói lại coi",
  "nói lại nhé",
  "con chưa nghe rõ",
  "nói gì",
  "nói gì cơ",
  "nói gì vậy",
  "nói lại được không",
  "hả",
  "gì cơ",
  "sao cơ",
  "cái gì cơ",
  "dạ sao",
  "nói lại",
  "nói lại đi",
  "nói lại được không",
  "lặp lại",
  "lặp lại đi",
  "nhắc lại",
  "nhắc lại đi",
  "con nói lại",
  "bác nói lại",
  "ông nói lại",
  "bà nói lại",
  "cô nói lại",
  "chú nói lại",
]);

const REPEAT_FILLERS = new Set(["please", "sorry", "ạ", "nhé", "nha", "đi", "lại", "a"]);

export function isRepeatRequest(text: string, locale?: "en" | "vi"): boolean {
  void locale;
  const withoutEvents = stripNonSpeechEvents(text);
  if (!/\p{L}/u.test(withoutEvents)) return false;

  const tokens = withoutAddress(tokeniseTranscript(withoutEvents));
  if (tokens.length === 0 || tokens.length > 7) return false;

  const full = tokens.join(" ");
  // A bare "sorry" is usually an apology for interrupting, not "say that again"; "sorry?" asks (audit 2026-12-09 D8).
  if (full === "sorry" && !withoutEvents.includes("?")) return false;
  if (EN_REPEAT_REQUESTS.has(full) || VI_REPEAT_REQUESTS.has(full)) return true;

  // Allow one politeness word at either end ("sorry, what?", "what, please", "nói lại đi ạ"), not both.
  const trimmed = tokens.slice();
  if (trimmed.length > 1 && REPEAT_FILLERS.has(trimmed[0]!)) trimmed.shift();
  else if (trimmed.length > 1 && REPEAT_FILLERS.has(trimmed[trimmed.length - 1]!)) trimmed.pop();
  const core = trimmed.join(" ");
  return EN_REPEAT_REQUESTS.has(core) || VI_REPEAT_REQUESTS.has(core);
}

/**
 * Thanks and warm comments ("thank you", "that's lovely", "cảm ơn bà"). Thanks go to the server, whose WARM route
 * answers with the person's own cited affectionate words; the room only keeps them from cancelling an answer still
 * being prepared. Warm comments are not questions and the server has no route for them, so the room keeps them
 * (as a question they were answered "Their stories do not mention that", found 2026-12-09). Kept apart from the
 * backchannel lists on purpose: mid-answer, "thanks" can mean "enough", so it must not keep the voice playing.
 * Whole short utterances only; anything that carries a request ("thanks, tell me more") is not matched.
 */
const EN_THANKS_CORE = new Set(["thank you", "thanks", "many thanks", "thank you kindly", "thanks a lot", "thanks so much", "thank you so much", "thank you very much", "thanks very much"]);
const EN_THANKS_KIN = ["grandma", "grandpa", "gran", "granny", "nana", "nan", "mum", "mom", "dad", "papa", "mama", "mother", "father"];
const EN_THANKS_TAIL = new Set([
  "", "for sharing", "for sharing that", "for telling me", "for telling me that", "for that", "again",
  ...EN_THANKS_KIN,
  ...EN_THANKS_KIN.map((kin) => `${kin} for sharing`),
  ...EN_THANKS_KIN.map((kin) => `${kin} for sharing that`),
]);
const EN_THANKS_LEAD = new Set(["", "ok", "okay", "oh", "well", "yes", "yeah", "aww", "wow", "alright"]);
const EN_COMMENT_CORE = new Set([
  "that's lovely",
  "that's beautiful",
  "that's wonderful",
  "that's sweet",
  "that's nice",
  "that's touching",
  "that's so nice",
  "that's so sweet",
  "that's so lovely",
  "that's so beautiful",
  "how lovely",
  "how beautiful",
  "how wonderful",
  "how sweet",
  "how touching",
  "lovely",
  "beautiful",
  "wonderful",
  "that's a lovely story",
  "what a lovely story",
  "what a beautiful story",
  "that's a beautiful story",
]);
const VI_THANKS = /^(?:(?:dạ|vâng|ôi|à|ừ|con|cháu|em|mình|tôi)\s+){0,2}(?:cảm ơn|cám ơn)(?:\s+(?:bà|ông|cô|chú|bác|dì|mẹ|ba|bố|anh|chị|bạn|nhiều|ạ|nhé|nha|rất nhiều|vì đã kể|đã kể|nhiều lắm|nhiều nha|nhiều ạ|bà nhiều|ông nhiều)){0,3}$/u;
const VI_COMMENT_CORE = new Set([
  "hay quá",
  "đẹp quá",
  "tuyệt quá",
  "dễ thương quá",
  "cảm động quá",
  "xúc động quá",
  "thật đẹp",
  "thật hay",
  "thật cảm động",
  "câu chuyện đẹp quá",
  "câu chuyện hay quá",
  "câu chuyện thật đẹp",
]);

function warmTokens(text: string): string[] | null {
  const withoutEvents = stripNonSpeechEvents(text).replace(/[’‘]/g, "'");
  if (withoutEvents.includes("?") || !/\p{L}/u.test(withoutEvents)) return null;
  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0 || tokens.length > 8) return null;
  return tokens;
}

function withoutLead(tokens: string[]): string {
  const rest = tokens.slice();
  while (rest.length > 1 && EN_THANKS_LEAD.has(rest[0]!) && rest[0] !== "") rest.shift();
  return rest.join(" ");
}

/** "Thank you", "thanks so much", "cảm ơn bà nhiều ạ": thanks and nothing else. */
export function isThanks(text: string): boolean {
  const tokens = warmTokens(text);
  if (!tokens) return false;
  if (VI_THANKS.test(tokens.join(" ")) || VI_THANKS_UNMARKED.test(tokens.join(" "))) return true;
  const joined = withoutLead(tokens);
  for (const core of EN_THANKS_CORE) {
    if (!joined.startsWith(core)) continue;
    if (EN_THANKS_TAIL.has(joined.slice(core.length).trim())) return true;
  }
  return false;
}

/** "That's lovely", "what a beautiful story", "hay quá": a warm comment and nothing else. */
export function isWarmComment(text: string): boolean {
  const tokens = warmTokens(text);
  if (!tokens) return false;
  return VI_COMMENT_CORE.has(tokens.join(" ")) || EN_COMMENT_CORE.has(withoutLead(tokens));
}

export function isThanksOrComment(text: string): boolean {
  return isThanks(text) || isWarmComment(text);
}

/**
 * An acknowledgement the room keeps instead of sending: "okay", "I see", "mm-hm", "that's lovely". True means it is
 * not a question. Thanks are not included: the server answers them warmly (see isThanks).
 */
export function isIdleAcknowledgement(text: string, locale?: "en" | "vi"): boolean {
  const withoutEvents = stripNonSpeechEvents(text);
  if (!/\p{L}/u.test(withoutEvents)) return false;
  if (isPoliteDecline(text)) return true;
  if (isThanks(text)) return false;
  return isWarmComment(text) || isBackchannelOrNonSpeech(text, locale);
}

/** "No thanks", "no, thank you, grandma", "dạ không ạ": a polite no, never a question (audit 2026-12-09 D7). */
const VI_DECLINE = /^(dạ |thôi )?(không|không cần|không cần đâu|thôi khỏi)( ạ| bà| ông| mẹ| ba| nha| nhé)*( cảm ơn| cám ơn)?( bà| ông| mẹ| ba| ạ)*$/u;

export function isPoliteDecline(text: string): boolean {
  const tokens = warmTokens(text);
  if (!tokens) return false;
  const joined = tokens.join(" ");
  return (
    new RegExp(`^(no|nope|nah)( (thanks|thank you|thank u))?( (${EN_THANKS_KIN.join("|")}))?$`).test(joined) ||
    /^(not (right )?now|maybe later|not today|not just yet|i'm fine|i am fine|i'm okay|i am okay|i'm good)( thanks| thank you)?$/.test(joined) ||
    VI_DECLINE.test(joined) ||
    VI_DECLINE_UNMARKED.test(joined)
  );
}

/**
 * "That's not what I asked" with no new question in it. The last answer missed, and the words that follow carry
 * nothing to look up, so sending them as a question made the memorial say "Their stories do not mention that"
 * (found 2026-12-09 with a live planner probe). A correction that names what was meant ("No, I meant your father")
 * is not matched: it goes through as a question. Whole short utterances only.
 */
const EN_COMPLAINTS = new Set([
  "you've misunderstood me",
  "you have misunderstood me",
  "that's the wrong story",
  "that is the wrong story",
  "that wasn't my question",
  "that was not my question",
  "that's not what i asked",
  "that is not what i asked",
  "that's not what i meant",
  "that is not what i meant",
  "that's not what i was asking",
  "that's not what i was asking about",
  "that's not my question",
  "that's not the question",
  "that isn't what i asked",
  "that isn't what i meant",
  "not what i asked",
  "not what i meant",
  "i didn't ask that",
  "i didn't ask about that",
  "i did not ask that",
  "wrong question",
  "you misunderstood",
  "you misunderstood me",
  "you misheard",
  "you misheard me",
  "you didn't understand",
  "you didn't understand me",
  "you got me wrong",
  "you didn't answer my question",
  "you did not answer my question",
  "you didn't answer the question",
  "that doesn't answer my question",
  "that didn't answer my question",
  "that's not an answer",
  "that's not it",
  "that's not right",
  "no that's not it",
]);
const VI_COMPLAINTS = new Set([
  "hiểu nhầm ý con rồi",
  "hiểu nhầm ý con",
  "hiểu nhầm rồi",
  "hiểu sai ý con rồi",
  "không phải vậy",
  "không phải thế",
  "không phải ý tôi",
  "không phải ý con",
  "không phải ý mình",
  "không phải ý em",
  "không phải ý cháu",
  "ý tôi không phải vậy",
  "ý con không phải vậy",
  "ý mình không phải vậy",
  "ý em không phải vậy",
  "ý cháu không phải vậy",
  "tôi không hỏi vậy",
  "con không hỏi vậy",
  "mình không hỏi vậy",
  "tôi không hỏi thế",
  "con không hỏi thế",
  "không phải câu tôi hỏi",
  "không phải câu con hỏi",
  "bạn hiểu sai rồi",
  "bạn hiểu lầm rồi",
  "hiểu sai rồi",
  "hiểu lầm rồi",
  "nghe nhầm rồi",
  "trả lời sai rồi",
  "trả lời không đúng",
  "không trả lời câu con hỏi",
  "không trả lời câu tôi hỏi",
  "con không hỏi cái đó",
  "tôi không hỏi cái đó",
  "con không hỏi chuyện đó",
  "bạn nghe nhầm rồi",
]);
const COMPLAINT_LEADS = new Set(["no", "nope", "sorry", "actually", "hmm", "oh", "uh", "um", "ơ", "à", "dạ", "không"]);

export function isMisunderstandingComplaint(text: string): boolean {
  const withoutEvents = stripNonSpeechEvents(text).replace(/[’‘]/g, "'");
  if (!/\p{L}/u.test(withoutEvents)) return false;
  const tokens = withoutAddress(tokeniseTranscript(withoutEvents));
  if (tokens.length === 0 || tokens.length > 9) return false;
  const full = tokens.join(" ");
  if (EN_COMPLAINTS.has(full) || VI_COMPLAINTS.has(full)) return true;
  // One lead-in word ("no, that's not what I asked"; "dạ, không phải ý con").
  const rest = tokens.slice();
  if (rest.length > 1 && COMPLAINT_LEADS.has(rest[0]!)) rest.shift();
  const core = rest.join(" ");
  return core !== full && (EN_COMPLAINTS.has(core) || VI_COMPLAINTS.has(core));
}

/**
 * Where a repeat request ("sorry, what?", "nói lại đi") goes. Pure, so the Talk room's routing is unit-tested.
 * - replay_held / replay_local_pause: the request interrupted a held barge-in or a local pause; the interruption
 *   stands and the last answer replays from its start.
 * - replay_speaking: the agent is speaking and nothing is held; the current answer stops and the last one replays.
 * - replay_idle: nothing is playing; the last answer replays.
 * - swallow_handoff: a thinking cue is handing off to an answer; the request is dropped rather than doubled.
 * - not_repair: no repair handling; the text goes to the planner as a normal question.
 */
export type RepairRoute =
  | "not_repair"
  | "replay_held"
  | "replay_local_pause"
  | "replay_speaking"
  | "replay_idle"
  | "swallow_handoff";

export function repairRoute(input: {
  text: string;
  locale?: "en" | "vi";
  held: boolean;
  localPause: boolean;
  speaking: boolean;
  handoff: boolean;
  hasAnswer: boolean;
}): RepairRoute {
  if (!isRepeatRequest(input.text, input.locale)) return "not_repair";
  if (input.held) return input.hasAnswer ? "replay_held" : "not_repair";
  if (input.localPause) return input.hasAnswer ? "replay_local_pause" : "not_repair";
  if (input.handoff) return "swallow_handoff";
  if (!input.hasAnswer) return "not_repair";
  return input.speaking ? "replay_speaking" : "replay_idle";
}

/**
 * What a possible or confirmed interruption does to a hold on the memorial's voice (owner decision 2026-12-07: duck and
 * keep speaking). "none" means no hold; "soft" means the voice is ducked and still playing; "hard" means it is paused.
 */
export type HoldState = "none" | "soft" | "hard";
export type HoldEvent =
  | "possible_interruption"
  | "backchannel"
  | "pause_command"
  | "decisive_partial"
  | "real_transcript"
  | "turn_dropped"
  | "hold_timeout";
export type HoldAction =
  | "start_soft_hold"
  | "start_hard_hold"
  | "resume_unducked"
  | "resume_paused"
  | "harden_then_pause"
  | "confirm_stop"
  | "ignore";

export function holdAction(input: { hold: HoldState; playing: boolean; event: HoldEvent }): HoldAction {
  const { hold, playing, event } = input;
  switch (event) {
    case "possible_interruption":
      if (hold !== "none") return "ignore";
      return playing ? "start_soft_hold" : "start_hard_hold";
    case "backchannel":
      if (hold === "soft") return "resume_unducked";
      if (hold === "hard") return "resume_paused";
      return "ignore";
    case "pause_command":
      if (hold === "soft") return "harden_then_pause";
      return "ignore";
    case "turn_dropped":
      return hold === "soft" ? "resume_unducked" : "ignore";
    case "decisive_partial":
    case "real_transcript":
    case "hold_timeout":
      return hold === "none" ? "ignore" : "confirm_stop";
  }
}

function foldPresence(text: string): string {
  return stripNonSpeechEvents(text)
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const PRESENCE_CHECKS = [
  // Bare "hello?", "you there?", "bà ơi?" (audit 2026-12-09 D3); only ever checked while an answer is in flight.
  /^(hello|hi|hey|hiya|alo|a lo)[?!.]*$/,
  /^((hello|hi|hey)[?!.,]* )*(are )?(you|u) (still )?there( (grandma|grandpa|gran|granny|nana|mum|mom|dad))?[?!. ]*$/,
  /^((hello|hi|hey)[?!.,]* )*(are|r) (you|u) (still )?(there|listening|here|with me)( (grandma|grandpa|gran|granny|nana|mum|mom|dad))?[?!. ]*$/,
  /^((hello|hi|hey)[?!.,]* )*(can|do) (you|u) hear me( now)?( (grandma|grandpa|gran|granny|nana|mum|mom|dad))?[?!. ]*$/,
  /^((a lo|alo)[?!.,]* )*(ba|ong|me|bo|cha|ma|noi|ngoai)( noi| ngoai)? oi[?!. ]*$/,
  /^((ba|ong|me|bo|cha|ma|noi|ngoai)( noi| ngoai)? oi[?!.,]* )?(ba|ong|me|bo|cha|ma|noi|ngoai)?( noi| ngoai)? ?(co )?(con )?(o )?(do|day) (khong|ko|k)[?!. ]*$/,
  /^((ba|ong|me|bo|cha|ma|noi|ngoai)( noi| ngoai)? oi[?!.,]* )?(ba|ong|me|bo|cha|ma|noi|ngoai)?( noi| ngoai)? ?(co )?(nghe|nghe thay) (con|chau|toi|em|minh)( noi)?( duoc)? (khong|ko|k)[?!. ]*$/,
  /^((hello|hi|hey)[?!.,]* )*(can|do) (you|u) hear me( now)?[?!. ]*$/,
  /^((hello|hi|hey)[?!.,]* )*(are|r) (you|u) (still )?(there|listening|here|with me)[?!. ]*$/,
  /^(hello[?!.,]*\s*){2,}$/,
  /^((hello|hi|hey)[?!.,]* )*(is )?any(one|body) (there|listening)[?!. ]*$/,
  /^((a lo|alo|chao)[?!.,]* )*(ba|ong|me|bo|cha|ma|ban)?( noi| ngoai)? ?(co )?(nghe|nghe thay) (con|chau|toi|em|minh)( noi)?( duoc)? khong[?!. ]*$/,
  /^((a lo|alo)[?!.,]* )*(ba|ong|me|bo|cha|ma|ban)?( noi| ngoai)? ?(con |van )?(o )?(do|day) khong[?!. ]*$/,
  /^((a lo|alo)[?!.,]*\s*)+$/,
];

/**
 * "Hello? Are you still there?", "bà có nghe con nói không?": a check that the room is listening, said most often while
 * an answer is still being prepared (C-G18). Sent as a question it cancelled that answer. Mirrors the server's PRESENCE
 * route, which answers it when nothing is in flight.
 */
export function isPresenceCheck(text: string): boolean {
  const folded = foldPresence(text);
  return folded.length > 0 && PRESENCE_CHECKS.some((pattern) => pattern.test(folded));
}

/**
 * Vietnamese without diacritics: ASR can return it, and many people type it that way. Every marked phrase list gets its
 * unmarked forms too, so "cam on ba", "khoan da" and "tiep di" are read like "cảm ơn bà", "khoan đã" and "tiếp đi"
 * (audit 2026-12-09, nomarks check). One-letter forms are skipped: "a", "u" and "o" would collide with English.
 */
const unmarkedText = (value: string): string => value.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/đ/gu, "d").replace(/Đ/gu, "D");
function addUnmarked(set: Set<string>): void {
  for (const value of [...set]) {
    const plain = unmarkedText(value);
    if (plain !== value && plain.length > 1) set.add(plain);
  }
}
for (const set of [
  STOP_OR_QUESTION_TOKENS, VI_SINGLE, PAUSE_PREFIX_FILLERS, PAUSE_SUFFIX_FILLERS, VI_PAUSE_COMMANDS,
  RESUME_PREFIX_FILLERS, VI_RESUME_COMMANDS, REPEAT_FILLERS, VI_REPEAT_REQUESTS, VI_COMMENT_CORE, VI_COMPLAINTS,
]) {
  addUnmarked(set);
}
// Unmarked backchannel phrases match only as a whole phrase, never as the start of one: "thật sự" would otherwise
// make the English word "that" look like the start of a backchannel ("explain that" lost a content word).
const VI_PHRASES_UNMARKED = new Set([...VI_PHRASES].map(unmarkedText).filter((plain) => !VI_PHRASES.has(plain)));
const VI_THANKS_UNMARKED = new RegExp(unmarkedText(VI_THANKS.source), "u");
const VI_DECLINE_UNMARKED = new RegExp(unmarkedText(VI_DECLINE.source), "u");

/**
 * What a pause command ("wait", "hold on", "khoan đã") acts on, in order: a voice held for a possible interruption,
 * a pause already in place, playback, or an answer still being prepared (held so it lands as text and waits for "go on",
 * audit D4). With none of these there is nothing to pause.
 */
export function pauseCommandTarget(state: { held: boolean; localPause: boolean; playing: boolean; preparing: boolean }): "held" | "already_paused" | "playback" | "answer" | "none" {
  if (state.held) return "held";
  if (state.localPause) return "already_paused";
  if (state.playing) return "playback";
  if (state.preparing) return "answer";
  return "none";
}
