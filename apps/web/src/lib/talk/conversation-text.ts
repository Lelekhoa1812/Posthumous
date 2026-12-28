import type { Exchange } from "./restored-exchanges";
import { stoppedReplyActionsOpen } from "./stop-waiting";

export type ConversationTextLabels = {
  /** "A conversation with {name}" style heading, already filled in. */
  title: string;
  /** The AI disclosure line (replies are generated from their stories). */
  aiNote: string;
  /** Label printed before each question. */
  you: string;
  /** Label printed before each reply. */
  reply: string;
  /** Label before the story names a reply drew from. */
  from: string;
  /** Divider between earlier lines and the new conversation. */
  newConversation: string;
};

/**
 * The conversation as plain text for the person to keep, built from what is already on their screen in this browser.
 * Nothing is sent or stored anywhere (Invariant 7). Answered turns are included, and a stopped turn that already
 * showed lines is kept. A turn answered with crisis resources is left out so a hard moment is not written into a file
 * by default. Every reply carries the AI note and the stories it came from, so the file cannot be mistaken for the
 * person's own words.
 */
export function conversationText(exchanges: readonly Exchange[], labels: ConversationTextLabels, date: string): string {
  const out: string[] = [labels.title, date, "", labels.aiNote];
  let sawEarlier = false;
  let wroteDivider = false;
  for (const item of exchanges) {
    if (!stoppedReplyActionsOpen(item.status, item.code, item.safety, item.lines.length) || item.lines.length === 0) continue;
    if (item.earlier) sawEarlier = true;
    if (sawEarlier && !item.earlier && !wroteDivider) {
      out.push("", labels.newConversation);
      wroteDivider = true;
    }
    out.push("", `${labels.you}: ${item.asked}`);
    for (const line of item.lines) {
      out.push(`${labels.reply}: ${line.text}`);
      const names = [...new Set(line.sources.map((source) => source.label))];
      if (names.length > 0) out.push(`  ${labels.from}: ${names.join("; ")}`);
    }
  }
  if (sawEarlier && !wroteDivider) out.push("", labels.newConversation);
  return `${out.join("\n")}\n`;
}
