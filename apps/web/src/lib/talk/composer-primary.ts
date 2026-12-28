/** Which primary composer action the talk room should offer. */
export function composerPrimaryKind(phase: string): "stop" | "send" {
  return phase === "thinking" ? "stop" : "send";
}
