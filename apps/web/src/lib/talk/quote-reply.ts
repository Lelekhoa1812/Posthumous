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

/** Quote plus a blank line for the follow-up. Cuts to the composer limit and says so. */
export function quoteReplyForComposer(
  lines: readonly { text: string }[],
  safety: string,
  max = 500,
): { text: string; cut: boolean } | null {
  const quoted = quoteReplyDraft(lines, safety);
  if (!quoted) return null;
  const ready = `${quoted}\n\n`;
  if (ready.length <= max) return { text: ready, cut: false };
  return { text: quoted.slice(0, max), cut: true };
}

/** A quote must not wipe a follow-up the listener already typed. */
export function quoteReplyMayReplace(draft: string): boolean {
  return draft.trim().length === 0;
}
