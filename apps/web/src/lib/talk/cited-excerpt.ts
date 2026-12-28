export function splitCitedExcerpt(
  excerpt: string,
  cited: string,
): { before: string; cited: string; after: string } | null {
  if (!cited) return null;
  const at = excerpt.indexOf(cited);
  if (at < 0) return null;
  if (excerpt.indexOf(cited, at + cited.length) >= 0) return null;
  return {
    before: excerpt.slice(0, at),
    cited,
    after: excerpt.slice(at + cited.length),
  };
}
