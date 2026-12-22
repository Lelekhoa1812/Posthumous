import type { TalkLine } from "@posthumous/contracts";

/**
 * Screen order for an answer's lines: the narrator's retold sentences first, then the rest in their own order
 * (ADR 0016 §12, quote first). Each line keeps its server index, which names its audio and its playing state, so the
 * narrator can be appended after her lines without moving them.
 */
export function leadFirst(lines: readonly TalkLine[]): Array<{ line: TalkLine; index: number }> {
  const indexed = lines.map((line, index) => ({ line, index }));
  return [...indexed.filter((item) => item.line.retold), ...indexed.filter((item) => !item.line.retold)];
}
