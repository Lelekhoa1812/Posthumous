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

/**
 * True when a transcript holds no spoken words: empty, punctuation only, or only bracketed sound events such as
 * "(coughs)" or "[laughter]" that transcribers emit for non-speech audio.
 */
export function isNonSpeechTranscript(text: string): boolean {
  const withoutEvents = text.normalize("NFC").replace(/\([^)]*\)|\[[^\]]*\]/gu, " ");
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
  const withoutEvents = text.normalize("NFC").replace(/\([^)]*\)|\[[^\]]*\]/gu, " ");
  if (withoutEvents.includes("?")) return false;
  if (!/\p{L}/u.test(withoutEvents)) return true;

  const tokens = withoutEvents
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'-]+/gu, " ")
    .split(/\s+/u)
    .map((token) => token.replace(/^['-]+|['-]+$/gu, ""))
    .filter((token) => token.length > 0);

  if (tokens.length === 0) return true;

  for (const token of tokens) {
    if (STOP_OR_QUESTION_TOKENS.has(token)) return false;
    for (const part of token.split(/['-]+/u)) {
      if (STOP_OR_QUESTION_TOKENS.has(part)) return false;
    }
  }

  return locale === "vi"
    ? matchesViBackchannel(tokens) || matchesEnBackchannel(tokens)
    : matchesEnBackchannel(tokens) || matchesViBackchannel(tokens);
}
