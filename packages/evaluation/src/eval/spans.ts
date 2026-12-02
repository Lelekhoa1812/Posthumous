/** Inverse of `quoteFileSpan` in adapter-live: source offsets back to indexes into the unit text. Null when the span is not inside one of the unit's spans. */
export function fileSpanToUnit(
  spans: readonly { charStart: number; charEnd: number }[],
  start: number,
  end: number,
): { start: number; end: number } | null {
  if (!(end > start)) return null;
  let cursor = 0;
  for (const span of spans) {
    const length = span.charEnd - span.charStart;
    if (length <= 0) continue;
    if (start >= span.charStart && end <= span.charEnd) {
      return { start: cursor + (start - span.charStart), end: cursor + (end - span.charStart) };
    }
    cursor += length;
  }
  return null;
}
