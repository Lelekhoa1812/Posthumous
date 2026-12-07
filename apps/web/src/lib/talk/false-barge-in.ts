/**
 * False interruptions and backchannels (mission T3 / Voice PR #1). A confirmed barge-in pauses the memorial's voice
 * instead of ending it. If what the listener said turns out to hold no words (a cough, a laugh, a door, or nothing the
 * transcriber could read) or is only a brief English/Vietnamese backchannel ("mm-hm", "yeah", "ừ", "dạ"), the voice
 * resumes where it paused. LiveKit Agents does the same with `resume_false_interruption` (2 s by default); here the
 * decision waits for the transcript, with HOLD_MAX_MS as the cap.
 */

/** Longest the voice stays paused waiting for the transcript. After it, the interruption stands. */
export const HOLD_MAX_MS = 6000;

/**
 * Tokens that always signal a real interruption or question, never a passive backchannel.
 * Checked across both languages regardless of room locale.
 */
const STOP_OR_QUESTION_TOKENS = new Set([
  "stop",
  "wait",
  "hold",
  "no",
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
]);

/** Two-word English backchannel phrases (including space-separated hyphen forms). */
const EN_PHRASES = new Set(["i see", "got it", "uh huh", "mm hm", "mm hmm"]);

/** Single-syllable Vietnamese backchannels (up to 3 syllables total when combined). */
const VI_SINGLE = new Set(["ừ", "ừm", "ừh", "ờ", "dạ", "vâng", "ạ", "à", "ồ", "ôi"]);

/** Two-syllable Vietnamese backchannel phrases. */
const VI_PHRASES = new Set(["đúng rồi", "vậy à", "thế à", "hay quá", "trời ơi"]);

function stripNonSpeechEvents(text: string): string {
  return text.normalize("NFC").replace(/\([^)]*\)|\[[^\]]*\]/gu, " ");
}

function tokeniseTranscript(withoutEvents: string): string[] {
  return withoutEvents
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'-]+/gu, " ")
    .split(/\s+/u)
    .map((token) => token.replace(/^['-]+|['-]+$/gu, ""))
    .filter((token) => token.length > 0);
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

/**
 * Counts words that are not part of known English or Vietnamese backchannel phrases/tokens.
 * Used for live partial transcripts so repeated backchannels or partial multi-word phrases
 * (such as the first syllable of "trời ơi") do not prematurely confirm an interruption.
 */
function countNonBackchannelWords(tokens: readonly string[], locale?: "en" | "vi"): number {
  const isPhrase = (pair: string): boolean =>
    locale === "vi" ? VI_PHRASES.has(pair) || EN_PHRASES.has(pair) : EN_PHRASES.has(pair) || VI_PHRASES.has(pair);
  const isSingle = (token: string): boolean =>
    locale === "vi" ? VI_SINGLE.has(token) || EN_SINGLE.has(token) : EN_SINGLE.has(token) || VI_SINGLE.has(token);

  let contentWords = 0;
  let i = 0;
  while (i < tokens.length) {
    if (i + 1 < tokens.length && isPhrase(`${tokens[i]} ${tokens[i + 1]}`)) {
      i += 2;
      continue;
    }
    if (isSingle(tokens[i]!)) {
      i += 1;
      continue;
    }
    contentWords += 1;
    i += 1;
  }
  return contentWords;
}

/**
 * True when a transcript holds no spoken words: empty, punctuation only, or only bracketed sound events such as
 * "(coughs)" or "[laughter]" that transcribers emit for non-speech audio.
 */
export function isNonSpeechTranscript(text: string): boolean {
  const withoutEvents = stripNonSpeechEvents(text);
  return !/\p{L}/u.test(withoutEvents);
}

function matchesEnBackchannel(tokens: string[]): boolean {
  if (tokens.length === 0 || tokens.length > 2) return false;
  if (tokens.length === 2 && EN_PHRASES.has(`${tokens[0]} ${tokens[1]}`)) return true;
  return tokens.every((token) => EN_SINGLE.has(token));
}

function matchesViBackchannel(tokens: string[]): boolean {
  if (tokens.length === 0 || tokens.length > 3) return false;
  function walk(index: number): boolean {
    if (index === tokens.length) return true;
    if (index + 2 <= tokens.length && VI_PHRASES.has(`${tokens[index]} ${tokens[index + 1]}`) && walk(index + 2)) {
      return true;
    }
    if (VI_SINGLE.has(tokens[index]!) && walk(index + 1)) {
      return true;
    }
    return false;
  }
  return walk(0);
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
  if (hasStopOrQuestionToken(tokens)) return false;

  return locale === "vi"
    ? matchesViBackchannel(tokens) || matchesEnBackchannel(tokens)
    : matchesEnBackchannel(tokens) || matchesViBackchannel(tokens);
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
  if (hasStopOrQuestionToken(tokens)) return true;

  const isPureBackchannel =
    locale === "vi"
      ? matchesViBackchannel(tokens) || matchesEnBackchannel(tokens)
      : matchesEnBackchannel(tokens) || matchesViBackchannel(tokens);
  if (isPureBackchannel) return false;

  return countNonBackchannelWords(tokens, locale) >= 2;
}

const PAUSE_PREFIX_FILLERS = new Set(["hey", "oh", "um", "uh", "uhm", "ok", "okay", "sorry", "dạ", "ừ", "ừm", "à", "ơi"]);
const PAUSE_SUFFIX_FILLERS = new Set(["please", "nhé", "nha", "ạ", "đi"]);

const EN_PAUSE_COMMANDS = new Set([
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
]);

const VI_PAUSE_COMMANDS = new Set([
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
]);

const RESUME_PREFIX_FILLERS = new Set([
  "ok",
  "okay",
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

  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0 || tokens.length > 6) return false;

  const full = tokens.join(" ");
  if (EN_PAUSE_COMMANDS.has(full) || VI_PAUSE_COMMANDS.has(full)) return true;

  let start = 0;
  let end = tokens.length;
  if (end - start > 1 && PAUSE_PREFIX_FILLERS.has(tokens[start]!)) start += 1;
  if (end - start > 1 && PAUSE_SUFFIX_FILLERS.has(tokens[end - 1]!)) end -= 1;
  const core = tokens.slice(start, end).join(" ");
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

  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0 || tokens.length > 6) return false;

  const full = tokens.join(" ");
  if (EN_RESUME_COMMANDS.has(full) || VI_RESUME_COMMANDS.has(full)) return true;

  let start = 0;
  let end = tokens.length;
  while (end - start > 1 && RESUME_PREFIX_FILLERS.has(tokens[start]!)) start += 1;
  const withoutPrefix = tokens.slice(start, end).join(" ");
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

const REPEAT_FILLERS = new Set(["please", "sorry", "ạ", "nhé", "nha", "đi", "lại"]);

export function isRepeatRequest(text: string, locale?: "en" | "vi"): boolean {
  void locale;
  const withoutEvents = stripNonSpeechEvents(text);
  if (!/\p{L}/u.test(withoutEvents)) return false;

  const tokens = tokeniseTranscript(withoutEvents);
  if (tokens.length === 0 || tokens.length > 6) return false;

  const full = tokens.join(" ");
  if (EN_REPEAT_REQUESTS.has(full) || VI_REPEAT_REQUESTS.has(full)) return true;

  // Allow one politeness word at either end ("sorry, what?", "what, please", "nói lại đi ạ"), not both.
  const trimmed = tokens.slice();
  if (trimmed.length > 1 && REPEAT_FILLERS.has(trimmed[0]!)) trimmed.shift();
  else if (trimmed.length > 1 && REPEAT_FILLERS.has(trimmed[trimmed.length - 1]!)) trimmed.pop();
  const core = trimmed.join(" ");
  return EN_REPEAT_REQUESTS.has(core) || VI_REPEAT_REQUESTS.has(core);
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
