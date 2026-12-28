/** Clipboard text for one answered reply. Crisis wording is never copied. */
export function copyReplyText(lines: readonly { text: string }[], safety: string): string | null {
  if (safety === "CRISIS") return null;
  const parts = lines.map((line) => line.text.trim()).filter((text) => text.length > 0);
  if (parts.length === 0) return null;
  return parts.join("\n\n");
}
