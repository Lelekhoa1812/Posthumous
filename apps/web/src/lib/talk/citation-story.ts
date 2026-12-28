const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The sheet can open more of the cited story only when a story id is present. */
export function citationStoryOpenable(storyId: string | undefined): boolean {
  return typeof storyId === "string" && UUID.test(storyId);
}

/** More of the cited story than the sheet window, whitespace collapsed. */
export function citationStoryText(text: string, max = 8000): string | null {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return clean.length <= max ? clean : clean.slice(0, max);
}

/** The open-story error stays visible even when the sheet already shows the cited excerpt. */
export function citationSheetErrorVisible(hasText: boolean, note: string): boolean {
  return hasText && note.length > 0;
}

/** The sheet shows the opened story when the listener asked for more, otherwise the window. */
export function citationSheetText(
  sheet: { excerpt?: string; storyText?: string } | null | undefined,
  storyOpen: boolean,
): string {
  if (storyOpen && sheet?.storyText) return sheet.storyText;
  return sheet?.excerpt ?? "";
}

const GENERIC_SHEET_LABELS = new Set(["Their story", "Câu chuyện của họ"]);

/** Loading and error notes for the citation sheet status region. */
export function citationSheetStatus(hasText: boolean, note: string): string {
  if (!note) return "";
  if (!hasText) return note;
  return citationSheetErrorVisible(hasText, note) ? note : "";
}

/** The cited span already on the line, collapsed for the citation button. */
export function citationButtonExcerpt(excerpt: string, max = 120): string {
  const clean = excerpt.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

/** The dialog title uses the opened story label, or the citation label already on the line. */
export function citationSheetTitle(
  sheetLabel: string | null | undefined,
  sourceLabel: string | null | undefined,
  fromStories: string,
  fromStory: (label: string) => string,
): string {
  const label = sheetLabel || sourceLabel || "";
  if (!label || GENERIC_SHEET_LABELS.has(label)) return fromStories;
  return fromStory(label);
}
