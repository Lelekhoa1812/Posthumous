import { copyReplyText } from "./copy-reply";

/** Composer draft for quoting one answered reply. Crisis wording is never quoted. */
export function quoteReplyDraft(lines: readonly { text: string }[], safety: string): string | null {
  const text = copyReplyText(lines, safety);
  if (!text) return null;
  return text
    .split("\n")
    .map((line) => (line.length > 0 ? `> ${line}` : ">"))
    .join("\n");
}
