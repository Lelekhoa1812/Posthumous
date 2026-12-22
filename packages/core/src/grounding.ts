import type { AnswerEnvelope, EnvelopeViolation, EvidenceRef } from "@posthumous/contracts";
import { envelopeViolations } from "@posthumous/contracts";

export type RetrievedEvidence = {
  segmentId: string;
  assetId?: string;
  version?: number;
  text?: string;
};

export type AllowedEvidence = ReadonlySet<string> | readonly string[] | readonly RetrievedEvidence[];

export type GroundingResult = { ok: true } | { ok: false; violations: EnvelopeViolation[] };

type CatalogEntry = { assetId?: string; version?: number; text?: string };

function catalogOf(allowed: AllowedEvidence): Map<string, CatalogEntry> {
  const map = new Map<string, CatalogEntry>();
  if (allowed instanceof Set) {
    for (const id of allowed) map.set(id, {});
    return map;
  }
  for (const value of allowed) {
    if (typeof value === "string") map.set(value, {});
    else map.set(value.segmentId, value);
  }
  return map;
}

function checkRef(
  ref: EvidenceRef,
  path: string,
  catalog: Map<string, CatalogEntry>,
  texts: readonly string[] | null,
  violations: EnvelopeViolation[],
): void {
  const entry = catalog.get(ref.segmentId);
  if (!entry) {
    violations.push({
      code: "evidence_not_in_retrieved_set",
      path,
      message: "the citation is not in the retrieved set",
    });
    return;
  }
  if (entry.assetId && entry.assetId !== ref.assetId) {
    violations.push({
      code: "evidence_not_in_retrieved_set",
      path,
      message: "the citation asset does not match the retrieved record",
    });
  }
  if (entry.version != null && entry.version !== ref.version) {
    violations.push({
      code: "evidence_not_in_retrieved_set",
      path,
      message: "the citation version does not match the retrieved record",
    });
  }
  if (entry.text == null || ref.charStart == null || ref.charEnd == null) return;
  if (ref.charStart < 0 || ref.charEnd > entry.text.length) {
    violations.push({ code: "quote_out_of_range", path, message: "the quote offsets fall outside the source" });
    return;
  }
  // A retold sentence (ADR 0016 phase 3) keeps exact offsets but does not contain the quote: the range and the
  // retrieved record are still checked above, the slice-in-sentence rule is not.
  if (texts === null) return;
  const slice = entry.text.slice(ref.charStart, ref.charEnd);
  // Sources can be hard-wrapped or double-spaced; the utterance shows the same words with single spaces.
  const flat = (value: string): string => value.replace(/\s+/g, " ").trim();
  const flatSlice = flat(slice);
  if (flatSlice.length === 0 || !texts.some((text) => flat(text).includes(flatSlice))) {
    violations.push({
      code: "quote_offset_mismatch",
      path,
      message: "the source slice is not the quote in the utterance",
    });
  }
}

/**
 * §7 grounding check. Every citation must be in the retrieved set.
 * When the source text and character offsets are both present, the slice must appear in the utterance.
 */
export function validateEnvelope(envelope: AnswerEnvelope, allowedEvidenceIds: AllowedEvidence): GroundingResult {
  const violations = [...envelopeViolations(envelope)];
  const catalog = catalogOf(allowedEvidenceIds);
  const texts = envelope.utterances.map((utterance) => utterance.text);
  envelope.utterances.forEach((utterance, index) => {
    utterance.evidence.forEach((ref, refIndex) => {
      checkRef(ref, `utterances.${index}.evidence.${refIndex}`, catalog, utterance.retold ? null : [utterance.text], violations);
    });
  });
  if (envelope.originalClip) {
    checkRef(envelope.originalClip, "originalClip", catalog, texts, violations);
  }
  return violations.length === 0 ? { ok: true } : { ok: false, violations };
}
