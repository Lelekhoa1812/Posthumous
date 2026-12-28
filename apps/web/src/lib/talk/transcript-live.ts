/** Voice-on stays off so the memorial voice is not read twice. Restore also stays off so history is not announced as new. */
export function transcriptLive(voiceOn: boolean, voiceAvailable: boolean, restoreSettled: boolean): "off" | "polite" {
  if (!restoreSettled) return "off";
  return voiceOn && voiceAvailable ? "off" : "polite";
}
