/** A new typed question or suggestion must not silently stop a waiting turn. */
export function waitingAskBlocked(phase: string): boolean {
  return phase === "thinking";
}

/** A typed, chip, retry, or hold-to-talk start waits until hands-free has finished reading the spoken words. */
export function typedAskAllowed(phase: string, transcribing: boolean): boolean {
  if (waitingAskBlocked(phase)) return false;
  return transcribing !== true;
}

/** A late hands-free transcript must not abort a waiting question or a hold-to-talk recording. */
export function lateHandsFreeTranscript(phase: string): boolean {
  return phase === "thinking" || phase === "listening";
}

/** After hold-to-talk release, the status line names transcription while the words are still being read. */
export function holdTranscribeVisible(transcribing: boolean, phase: string): boolean {
  return transcribing === true && phase === "ready";
}

/** Hands-free names transcription on the status line while the words are still being read. */
export function handsFreeTranscribeVisible(transcribing: boolean, phase: string): boolean {
  return transcribing === true && phase === "ready";
}

/** A hold-to-talk transcript is kept only when no later hold has started. */
export function holdTranscriptCurrent(started: number, current: number): boolean {
  return started === current;
}

/** A hold-to-talk transcript does not replace words already typed in the composer. */
export function holdTranscriptDraft(current: string, transcript: string): string {
  return current.trim() ? current : transcript;
}

/** Late kept speech names a waiting question, or a recording that is still in progress. */
export function lateSpokenKeptNote(phase: string, waiting: string, recording: string): string {
  return phase === "listening" ? recording : waiting;
}

/** A question must not start while hold-to-talk is opening the microphone or reading the released words. */
export function askAllowedDuringHoldWait(holdMicStarting: boolean, holdTranscribing: boolean): boolean {
  return holdMicStarting !== true && holdTranscribing !== true;
}

/** A hold release still ends the wait when the microphone is opening and recording has not started. */
export function holdReleaseClearsWait(recording: boolean, opening: boolean): boolean {
  return recording === true || opening === true;
}

/** The hold button names the microphone wait instead of inviting another hold. */
export function holdButtonLabel(listening: boolean, opening: boolean, listeningCopy: string, openingCopy: string, holdCopy: string): string {
  if (listening === true) return listeningCopy;
  if (opening === true) return openingCopy;
  return holdCopy;
}

/** A leftover stop should not hide the next current sentence or keep Ask again after a new hold. */
export function leftoverStopIssue(issue: string | null): boolean {
  return issue === "turn_cancelled" || issue === "turn_cancel_unconfirmed";
}

/** A current listener-action note may cover a leftover stop. A network drop stays the needed sentence. */
export function currentNoteOverLeftoverStop(note: string, issue: string | null, currentNotes: readonly string[]): boolean {
  return leftoverStopIssue(issue) && currentNotes.some((item) => note === item || note.startsWith(`${item} `));
}

/** Clearing the composer ends a check-words or kept-typed-words wait. */
export function composerWaitNoteCleared(note: string, draft: string, waitingNotes: readonly string[], keepNotes: readonly string[] = []): string {
  if (draft.trim().length !== 0) return note;
  const kept = keepNotes.find((item) => note === item || note.startsWith(`${item} `));
  if (kept) {
    if (note === kept) return kept;
    const remainder = note.slice(kept.length).trim();
    const waiting = waitingNotes.find((item) => remainder === item || remainder.startsWith(`${item} `));
    const after = waiting ? (remainder === waiting ? "" : remainder.slice(waiting.length).trim()) : remainder;
    return after ? `${kept} ${after}` : kept;
  }
  const waiting = waitingNotes.find((item) => note === item || note.startsWith(`${item} `));
  if (waiting) return note === waiting ? "" : note.slice(waiting.length).trim();
  return note;
}

/** Ask again stays hidden while waiting composer words remain, even if a later note replaces the wait sentence. */
export function composerWaitActive(waiting: boolean, draft: string): boolean {
  return waiting === true && draft.trim().length > 0;
}

/** A combined wait-exit note still counts as the named wait sentence. */
export function waitExitNoteActive(note: string, notes: readonly string[]): boolean {
  return notes.some((item) => note === item || note.startsWith(`${item} `));
}

/** Withdrawing Play reply must not leave the autoplay recovery sentence on the status line. */
export function autoplayRecoveryNoteCleared(note: string, autoplayNote: string): string {
  if (!autoplayNote) return note;
  if (note === autoplayNote) return "";
  const suffix = ` ${autoplayNote}`;
  if (note.endsWith(suffix)) return note.slice(0, -suffix.length);
  const prefix = `${autoplayNote} `;
  if (note.startsWith(prefix)) return note.slice(prefix.length);
  const middle = ` ${autoplayNote} `;
  const at = note.indexOf(middle);
  if (at !== -1) return `${note.slice(0, at)} ${note.slice(at + middle.length)}`;
  return note;
}
