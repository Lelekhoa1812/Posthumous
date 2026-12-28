/** After an answer arrives, replace an empty or still-working note with the ready sentence. */
export function answerReadyNote(current: string, ready: string, stillWorking: string): string {
  if (current === "" || current === stillWorking) return ready;
  return current;
}
