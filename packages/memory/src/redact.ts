import { locateQuote } from "./quotes";

/** One evidence quote of a RESTRICTED claim on a segment. Offsets index the segment's native text. */
export type RestrictedQuote = { quote: string | null; start: number | null; end: number | null };

export type Redaction = {
  /** The segment text without the restricted sentences. Never empty. */
  text: string;
  /** Character ranges of the original text that were removed, in order. */
  cut: ReadonlyArray<readonly [number, number]>;
};

const sentences = new Intl.Segmenter("und", { granularity: "sentence" });

/** Every place the quote occurs. Whitespace runs may differ in length. */
function occurrences(text: string, quote: string): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  let from = 0;
  while (from < text.length) {
    const hit = locateQuote(text.slice(from), quote);
    if (!hit) break;
    found.push([from + hit.start, from + hit.end]);
    from += Math.max(hit.end, hit.start + 1);
  }
  return found;
}

function validOffsets(text: string, item: RestrictedQuote): [number, number] | null {
  const { start, end } = item;
  if (start == null || end == null || !Number.isInteger(start) || !Number.isInteger(end)) return null;
  return start >= 0 && end > start && end <= text.length ? [start, end] : null;
}

/**
 * Remove every sentence that touches a restricted quote. Returns null when the segment cannot be stripped safely
 * (no quote, a quote that no longer matches the text, or nothing left): the caller hides
 * the whole segment. With no restricted quotes the text is returned unchanged.
 */
export function redactRestricted(text: string, quotes: readonly RestrictedQuote[]): Redaction | null {
  if (quotes.length === 0) return { text, cut: [] };
  const hits: Array<[number, number]> = [];
  for (const item of quotes) {
    const offsets = validOffsets(text, item);
    // Offsets alone are not trusted: evidence rows carry no segment version, so an edit can leave them stale.
    if (!item.quote) return null;
    const found = occurrences(text, item.quote);
    if (found.length === 0) return null;
    hits.push(...found);
    // A reviewed offset that disagrees with the text match is cut as well: hiding more is the safe side.
    if (offsets) hits.push(offsets);
  }

  const spans = [...sentences.segment(text)].map((part) => [part.index, part.index + part.segment.length] as const);
  const kept: string[] = [];
  const cut: Array<[number, number]> = [];
  let run = "";
  for (const [start, end] of spans) {
    if (hits.some(([from, to]) => from < end && to > start)) {
      const previous = cut[cut.length - 1];
      if (previous && previous[1] === start) previous[1] = end;
      else cut.push([start, end]);
      if (run.trim()) kept.push(run.trim());
      run = "";
    } else {
      run += text.slice(start, end);
    }
  }
  if (run.trim()) kept.push(run.trim());
  const joined = kept.join("\n\n");
  return joined ? { text: joined, cut } : null;
}

/** True when the quote sits, even partly, inside removed text, or cannot be placed at all. */
export function quoteTouchesCut(original: string, quote: string | null, cut: Redaction["cut"]): boolean {
  if (cut.length === 0) return false;
  if (!quote) return true;
  const found = occurrences(original, quote);
  return found.length === 0 || found.some(([from, to]) => cut.some(([start, end]) => from < end && to > start));
}
