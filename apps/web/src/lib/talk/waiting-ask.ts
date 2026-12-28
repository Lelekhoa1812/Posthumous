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
