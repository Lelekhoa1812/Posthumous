import type { StyleProfile } from "../types";
import { SIGNATURE_PHRASE_MIN_SEGMENTS, SIGNATURE_PHRASE_MIN_USES } from "./constants";
import type { StyleGuide } from "./types";

const per100 = (count: number, words: number) => (words > 0 ? (count / words) * 100 : 0);

/** ADR 0010 §3: only phrases with enough evidence are usable, and the keeper's hidden phrases never are. */
export function renderStyleGuide(
  profile: StyleProfile,
  opts: { relationshipScope: string | null; maxPhrases?: number; hiddenPhrases?: readonly string[] },
): StyleGuide {
  const maxPhrases = opts.maxPhrases ?? 5;
  const hidden = new Set((opts.hiddenPhrases ?? []).map((p) => p.normalize("NFC").toLowerCase()));
  const addressTerms = profile.addressTerms.map((f) => f.text);
  const signaturePhrases = profile.signaturePhrases
    .filter((f) => f.count >= SIGNATURE_PHRASE_MIN_USES && new Set(f.evidenceSegmentIds).size >= SIGNATURE_PHRASE_MIN_SEGMENTS)
    .filter((f) => !hidden.has(f.text.normalize("NFC").toLowerCase()))
    .slice(0, maxPhrases)
    .map((f) => ({ text: f.text, usageHint: "sparingly", ratePer100Words: per100(f.count, profile.sampleWords) }));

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