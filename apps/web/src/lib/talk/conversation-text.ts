import type { Exchange } from "./restored-exchanges";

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
};

/**
 * The conversation as plain text for the person to keep, built from what is already on their screen in this browser.
 * Nothing is sent or stored anywhere (Invariant 7). Only answered turns are included, and a turn that was answered with
 * crisis resources is left out so a hard moment is not written into a file by default. Every reply carries the AI note
 * and the stories it came from, so the file cannot be mistaken for the person's own words.
 */
export function conversationText(exchanges: readonly Exchange[], labels: ConversationTextLabels, date: string): string {
  const out: string[] = [labels.title, date, "", labels.aiNote];
  for (const item of exchanges) {
    if (item.status !== "answered" || item.safety === "CRISIS") continue;
    out.push("", `${labels.you}: ${item.asked}`);
    for (const line of item.lines) {
      out.push(`${labels.reply}: ${line.text}`);
      const names = [...new Set(line.sources.map((source) => source.label))];
      if (names.length > 0) out.push(`  ${labels.from}: ${names.join("; ")}`);
    }
  }
  return `${out.join("\n")}\n`;
}
