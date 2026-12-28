/** After an answer arrives, replace an empty, still-working, or restore-speech note with the ready sentence. */
export function answerReadyNote(current: string, ready: string, stillWorking: string, replaceable: readonly string[] = []): string {
  if (current === "" || current === stillWorking || replaceable.includes(current)) return ready;
  return current;
}
