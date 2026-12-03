/**
 * False interruptions (mission T3). A confirmed barge-in pauses the memorial's voice instead of ending it. If what the
 * listener said turns out to hold no words (a cough, a laugh, a door, or nothing the transcriber could read), the voice
 * resumes where it paused. LiveKit Agents does the same with `resume_false_interruption` (2 s by default); here the
 * decision waits for the transcript, with HOLD_MAX_MS as the cap.
 */

/** Longest the voice stays paused waiting for the transcript. After it, the interruption stands. */
export const HOLD_MAX_MS = 6000;

/**
 * True when a transcript holds no spoken words: empty, punctuation only, or only bracketed sound events such as
 * "(coughs)" or "[laughter]" that transcribers emit for non-speech audio.
 */
export function isNonSpeechTranscript(text: string): boolean {
  const withoutEvents = text.replace(/\([^)]*\)|\[[^\]]*\]/gu, " ");
  return !/\p{L}/u.test(withoutEvents);
}
