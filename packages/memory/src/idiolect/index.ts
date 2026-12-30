export { buildStyleProfile } from "./build";
export { renderStyleGuide } from "./render";
export { approvePersonaVersionTx, buildPersonaVersion, insertPersonaDraft, personaEvidenceIsCurrent, personaPassages, styleProfileFor, type EvidenceManifestRow } from "./persona";
export { languageSpansFor, segmentLanguageFromSpans, type LanguageSpan, type SegmentLanguage } from "./spans";
export {
  FIDELITY_MIN_SEGMENTS,
  FIDELITY_MIN_WORDS_LOW,
  FIDELITY_MIN_WORDS_MEDIUM,
  FIDELITY_MIN_WORDS_NONE,
} from "./constants";
export type { BuildStyleProfileOpts, StyleGuide, StyleSegment, PersonaVersionRef } from "./types";