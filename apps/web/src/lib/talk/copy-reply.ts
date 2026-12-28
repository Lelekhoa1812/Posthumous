/** Clipboard text for one answered reply. Crisis wording is never copied. */
export function copyReplyText(
  lines: readonly { text: string }[],
  safety: string,
  aiLabel?: string,
): string | null {
  if (safety === "CRISIS") return null;
  const parts = lines.map((line) => line.text.trim()).filter((text) => text.length > 0);
  if (parts.length === 0) return null;
  const body = parts.join("\n\n");
  const label = aiLabel?.trim();
  return label ? `${label}\n\n${body}` : body;
}
