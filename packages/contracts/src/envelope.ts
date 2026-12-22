import { z } from "zod";
import {
  DisclosureSchema,
  EffectiveModeSchema,
  ResponseClassSchema,
  UtteranceKindSchema,
  type Disclosure,
  type EffectiveMode,
  type ResponseClass,
  type UtteranceKind,
} from "./enums";
import { EvidenceRefSchema, evidenceRefViolations, issuePath, type EnvelopeViolation, type EvidenceRef } from "./evidence";
import { UuidSchema } from "./ids";

const GROUNDED: ReadonlySet<UtteranceKind> = new Set(["DIRECT", "CORROBORATED"]);
const REFUSAL: ReadonlySet<ResponseClass> = new Set(["ABSTAIN", "BLOCK", "NEUTRAL"]);
const GENERATED_MODES: ReadonlySet<EffectiveMode> = new Set([
  "PREVIEW",
  "MEMORIAL_TEXT",
  "MEMORIAL_VOICE",
  "MEMORIAL_VIDEO",
]);
const PLAYBACK_MODES: ReadonlySet<EffectiveMode> = new Set([
  "ARCHIVE",
  "PREVIEW",
  "MEMORIAL_TEXT",
  "MEMORIAL_VOICE",
  "MEMORIAL_VIDEO",
]);

export type VerifiedUtterance = {
  text: string;
  kind: UtteranceKind;
  claimIds: string[];
  evidence: EvidenceRef[];
  /**
   * A narrator sentence that retells its cited quotes instead of showing them (ADR 0016 phase 3). Set only by the
   * answer pipeline after its server checks and entailment reading passed. Its citations keep exact offsets, but the
   * quoted slice need not appear in this sentence.
   */
  retold?: true;
};

export type AnswerEnvelope = {
  turnId: string;
  snapshotId: string;
  policyEpoch: number;
  mode: EffectiveMode;
  disclosure: Disclosure;
  utterances: VerifiedUtterance[];
  outcome: ResponseClass;
  originalClip?: EvidenceRef;
};

function push(
  issues: EnvelopeViolation[],
  code: string,
  path: string,
  message: string,
): void {
  issues.push({ code, path, message });
}

/**
 * Cross-field rules from BUILD.md §4 and §7.
 * A grounded sentence carries at least one EvidenceRef.
 * A refusal (ABSTAIN, BLOCK, NEUTRAL) carries none.
 * Mode and disclosure are the labels the client must show.
 */
export function envelopeViolations(envelope: AnswerEnvelope): EnvelopeViolation[] {
  const issues: EnvelopeViolation[] = [];
  if (envelope.utterances.length === 0) {
    push(issues, "empty_utterances", "utterances", "an envelope has at least one utterance");
  }

  const grounded = envelope.utterances.filter((utterance) => GROUNDED.has(utterance.kind));
  const unknowns = envelope.utterances.filter((utterance) => utterance.kind === "UNKNOWN");

  envelope.utterances.forEach((utterance, index) => {
    const base = `utterances.${index}`;
    if (GROUNDED.has(utterance.kind) && utterance.evidence.length < 1) {
      push(issues, "grounded_missing_evidence", `${base}.evidence`, "a grounded sentence needs an EvidenceRef");
    }
    if (utterance.retold && (!GROUNDED.has(utterance.kind) || utterance.evidence.length < 1)) {
      push(issues, "retold_not_grounded", `${base}.retold`, "only a cited DIRECT or CORROBORATED sentence may retell its quotes");
    }
    if ((utterance.kind === "UNKNOWN" || utterance.kind === "SYSTEM") && utterance.evidence.length > 0) {
      push(issues, "bare_utterance_has_evidence", `${base}.evidence`, "UNKNOWN and SYSTEM sentences carry no evidence");
    }
    if ((utterance.kind === "UNKNOWN" || utterance.kind === "SYSTEM") && utterance.claimIds.length > 0) {
      push(issues, "bare_utterance_has_claims", `${base}.claimIds`, "UNKNOWN and SYSTEM sentences carry no claim ids");
    }
  });

  if (envelope.originalClip && envelope.outcome !== "ORIGINAL_PLAYBACK") {
    push(issues, "clip_not_allowed", "originalClip", "originalClip is only valid for ORIGINAL_PLAYBACK");
  }

  if (REFUSAL.has(envelope.outcome)) {
    if (envelope.mode !== "NEUTRAL") {
      push(issues, "refusal_mode", "mode", "a refusal uses NEUTRAL mode");
    }
    if (envelope.disclosure !== "SYSTEM") {
      push(issues, "refusal_disclosure", "disclosure", "a refusal uses the SYSTEM disclosure");
    }
    if (envelope.originalClip) {
      push(issues, "refusal_has_clip", "originalClip", "a refusal carries no clip");
    }
    envelope.utterances.forEach((utterance, index) => {
      if (utterance.kind !== "UNKNOWN" && utterance.kind !== "SYSTEM") {
        push(issues, "refusal_kind", `utterances.${index}.kind`, "a refusal is UNKNOWN or SYSTEM");
      }
      if (utterance.evidence.length > 0) {
        push(issues, "refusal_has_evidence", `utterances.${index}.evidence`, "a refusal carries no EvidenceRef");
      }
    });
    return issues;
  }

  if (envelope.outcome === "ORIGINAL_PLAYBACK") {
    if (!envelope.originalClip) {
      push(issues, "playback_missing_clip", "originalClip", "ORIGINAL_PLAYBACK needs originalClip");
    }
    if (envelope.disclosure !== "ORIGINAL_RECORDING") {
      push(issues, "playback_disclosure", "disclosure", "playback uses the ORIGINAL_RECORDING label");
    }
    if (!PLAYBACK_MODES.has(envelope.mode)) {
      push(issues, "playback_mode", "mode", "playback is not a NEUTRAL mode");
    }
    return issues;
  }

  // Asking back names stories, so it is a claim about them: one checked sentence that cites each story it offers.
  if (envelope.outcome === "CLARIFY") {
    if (envelope.disclosure !== "AI_REPRESENTATION") {
      push(issues, "disclosure_mismatch", "disclosure", "a generated question uses the AI_REPRESENTATION label");
    }
    if (!GENERATED_MODES.has(envelope.mode)) {
      push(issues, "mode_outcome_mismatch", "mode", "CLARIFY uses a generated mode");
    }
    const offer = envelope.utterances[0];
    if (envelope.utterances.length !== 1 || !offer?.retold || !GROUNDED.has(offer.kind)) {
      push(issues, "clarify_shape", "utterances", "CLARIFY is one checked sentence that cites the stories it offers");
    } else if (new Set(offer.evidence.map((ref) => ref.segmentId)).size < 2) {
      push(issues, "clarify_options", "utterances.0.evidence", "CLARIFY cites at least two different stories");
    }
    return issues;
  }

  if (envelope.outcome === "ANSWER" || envelope.outcome === "PARTIAL") {
    if (envelope.disclosure !== "AI_REPRESENTATION") {
      push(issues, "disclosure_mismatch", "disclosure", "a generated answer uses the AI_REPRESENTATION label");
    }
    if (!GENERATED_MODES.has(envelope.mode)) {
      push(issues, "mode_outcome_mismatch", "mode", "ANSWER and PARTIAL use a generated mode");
    }
    if (grounded.length < 1) {
      push(issues, "answer_not_grounded", "utterances", "ANSWER and PARTIAL need a grounded sentence");
    }
    if (envelope.outcome === "ANSWER") {
      envelope.utterances.forEach((utterance, index) => {
        if (utterance.kind === "UNKNOWN" || utterance.kind === "SYSTEM") {
          push(issues, "answer_has_gap", `utterances.${index}.kind`, "ANSWER does not include UNKNOWN or SYSTEM");
        }
      });
    }
    if (envelope.outcome === "PARTIAL" && unknowns.length < 1) {
      push(issues, "partial_missing_unknown", "utterances", "PARTIAL includes an UNKNOWN sentence for the gap");
    }
  }

  return issues;
}

export const VerifiedUtteranceSchema = z.strictObject({
  text: z.string().min(1),
  kind: UtteranceKindSchema,
  claimIds: z.array(UuidSchema),
  evidence: z.array(EvidenceRefSchema),
  retold: z.literal(true).optional(),
});

export const AnswerEnvelopeSchema = z
  .strictObject({
    turnId: UuidSchema,
    snapshotId: UuidSchema,
    policyEpoch: z.number().int().nonnegative(),
    mode: EffectiveModeSchema,
    disclosure: DisclosureSchema,
    utterances: z.array(VerifiedUtteranceSchema).min(1),
    outcome: ResponseClassSchema,
    originalClip: EvidenceRefSchema.optional(),
  })
  .superRefine((envelope, ctx) => {
    for (const violation of envelopeViolations(envelope)) {
      ctx.addIssue({ code: "custom", message: `${violation.code}: ${violation.message}`, path: issuePath(violation.path) });
    }
    envelope.utterances.forEach((utterance, index) => {
      utterance.evidence.forEach((ref, refIndex) => {
        for (const violation of evidenceRefViolations(ref, `utterances.${index}.evidence.${refIndex}`)) {
          ctx.addIssue({ code: "custom", message: violation.message, path: issuePath(violation.path) });
        }
      });
    });
    if (envelope.originalClip) {
      for (const violation of evidenceRefViolations(envelope.originalClip, "originalClip")) {
        ctx.addIssue({ code: "custom", message: violation.message, path: issuePath(violation.path) });
      }
    }
  });
