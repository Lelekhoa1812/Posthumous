/**
 * The language a thinking cue should be in: the one the question was asked in, not the one the screen is set to
 * (local room 2026-12-23: a Vietnamese question on an English screen got "Mm, one moment."). Capitalised words are
 * left out, because an English question may hold "Huế" or "Bà Linh". Same reading as `sentenceLanguage` in the answer
 * package, which the client bundle does not include.
 */
const ENGLISH = new Set("who what when where why how which is was were are did does tell about you your she he her his".split(" "));

export function cueLocale(question: string, screen: "en" | "vi"): "en" | "vi" {
  const words = question.normalize("NFC").split(/[^\p{L}'’]+/u).filter(Boolean);
  const lower = words.filter((word) => !/^\p{Lu}/u.test(word));
  if (lower.some((word) => /[^\x00-\x7f'’]/.test(word))) return "vi";
  if (words.some((word) => ENGLISH.has(word.toLowerCase()))) return "en";
  return screen;
}
