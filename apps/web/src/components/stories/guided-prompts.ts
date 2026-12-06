import type { GuidedPromptId, GuidedPromptItem } from "@/lib/i18n/stories";

export type GuidedDraftFields = {
  title: string;
  text: string;
};

export type ApplyGuidedPromptResult =
  | { status: "applied"; title: string; text: string; promptId: GuidedPromptId }
  | { status: "confirm_required"; prompt: GuidedPromptItem };

/**
 * True when the user has typed their own title or story text beyond an unedited
 * previously-selected guided prompt.
 */
export function hasUserTypedDraft(draft: GuidedDraftFields, appliedPrompt: GuidedPromptItem | null): boolean {
  const title = draft.title.trim();
  const text = draft.text.trim();
  const titleCustomized = title !== "" && (!appliedPrompt || title !== appliedPrompt.title.trim());
  const textCustomized = text !== "" && (!appliedPrompt || text !== appliedPrompt.cue.trim());
  return titleCustomized || textCustomized;
}

/**
 * Applies a guided memory prompt to a story draft without overwriting text the
 * user already typed unless `force` is true (confirmed) or the draft is empty / unedited.
 */
export function applyGuidedPrompt(
  draft: GuidedDraftFields,
  prompt: GuidedPromptItem,
  opts?: { appliedPrompt?: GuidedPromptItem | null; force?: boolean },
): ApplyGuidedPromptResult {
  const force = Boolean(opts?.force);
  const appliedPrompt = opts?.appliedPrompt ?? null;
  if (!force && hasUserTypedDraft(draft, appliedPrompt)) {
    return { status: "confirm_required", prompt };
  }
  return {
    status: "applied",
    title: prompt.title,
    text: `${prompt.cue}\n\n`,
    promptId: prompt.id,
  };
}
