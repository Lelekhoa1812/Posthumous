import type { StyleProfile } from "../types";
import type { StyleGuide } from "./types";

export function renderStyleGuide(
  profile: StyleProfile,
  opts: { relationshipScope: string | null; maxPhrases?: number },
): StyleGuide {
  const maxPhrases = opts.maxPhrases ?? 5;
  const addressTerms = profile.addressTerms.map((f) => f.text);
  const signaturePhrases = profile.signaturePhrases.slice(0, maxPhrases).map((f) => ({
    text: f.text,
    usageHint: f.count >= 5 ? "sparingly" : "rare",
  }));

  const fillers = profile.fillers.map((f) => ({
    text: f.text,
    maxPer100Words: profile.sampleWords > 0 ? Math.max(1, Math.ceil((f.count / profile.sampleWords) * 100)) : 0,
  }));

  const self = profile.selfReference[0]?.text ?? null;

  return {
    relationshipScope: opts.relationshipScope,
    addressTerms,
    signaturePhrases,
    fillers,
    targetSentenceLength: profile.sentenceLength
      ? { meanWords: profile.sentenceLength.meanWords, p50Words: profile.sentenceLength.p50Words }
      : { meanWords: 12, p50Words: 10 },
    selfReferenceTerm: self,
    questionRate: profile.questionRate,
    codeSwitchLanguages: profile.codeSwitching?.languages ?? [profile.locale.split("-")[0] ?? "en"],
  };
}