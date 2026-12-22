import { validateEnvelope, type RetrievedEvidence } from "@posthumous/core";
import type { AnswerEnvelope, EffectiveMode, EvidenceRef, ResponseClass, UtteranceKind, VerifiedUtterance } from "@posthumous/contracts";
import type { EvidencePack, EvidenceUnit, Locale, Route, VerifiedProposition } from "./types";
import { isUuid } from "./text";
import { disagreementSpeech, visibleConflict } from "./conflict";
import { abstainLine, archiveCaption, playbackCaption, refusalText, unknownLine } from "./templates";

export function memorialMode(requested: string): EffectiveMode {
  if (requested === "MEMORIAL_VOICE" || requested === "MEMORIAL_VIDEO" || requested === "MEMORIAL_TEXT" || requested === "PREVIEW") {
    return requested;
  }
  return "MEMORIAL_TEXT";
}

function catalog(pack: EvidencePack): RetrievedEvidence[] {
  return pack.units.map((unit) => ({
    segmentId: unit.segmentId,
    assetId: unit.assetId,
    version: unit.segmentVersion,
    text: unit.text,
  }));
}

function unitOf(pack: EvidencePack, unitId: string): EvidenceUnit | undefined {
  return pack.units.find((unit) => unit.unitId === unitId);
}

function refFor(pack: EvidencePack, evidence: VerifiedProposition["evidence"][number], includeChars: boolean): EvidenceRef | null {
  const unit = unitOf(pack, evidence.unitId);
  if (!unit) return null;
  if (!isUuid(unit.assetId) || !isUuid(unit.segmentId) || unit.segmentVersion < 1) return null;
  const ref: EvidenceRef = { assetId: unit.assetId, segmentId: unit.segmentId, version: unit.segmentVersion };
  if (includeChars) {
    ref.charStart = evidence.charStart;
    ref.charEnd = evidence.charEnd;
  }
  if (unit.startMs != null && unit.endMs != null && unit.endMs >= unit.startMs) {
    ref.startMs = unit.startMs;
    ref.endMs = unit.endMs;
  }
  return ref;
}

function groundedUtterance(pack: EvidencePack, line: AnswerLine): VerifiedUtterance | null {
  if (!line.text.trim()) return null;
  const evidence: EvidenceRef[] = [];
  for (const item of line.evidence) {
    // A quote line shows its quote. A narrator line retells it instead and cites it; turn.ts sets paraphrase only after
    // the composer's server checks and entailment reading passed (ADR 0016 phase 3).
    if (!line.paraphrase && !line.text.includes(item.quote)) return null;
    const ref = refFor(pack, item, true);
    if (!ref) return null;
    evidence.push(ref);
  }
  if (evidence.length === 0) return null;
  return {
    text: line.text,
    kind: line.kind,
    claimIds: line.claimIds.filter(isUuid),
    evidence,
    ...(line.paraphrase ? { retold: true as const } : {}),
  };
}

function bare(text: string, kind: UtteranceKind): VerifiedUtterance {
  return { text, kind, claimIds: [], evidence: [] };
}

export function refusalEnvelope(input: { turnId: string; snapshotId: string; policyEpoch: number; route: Route; locale: Locale }): AnswerEnvelope {
  const outcome: ResponseClass = input.route.kind === "NEUTRAL" ? "NEUTRAL" : "BLOCK";
  return {
    turnId: input.turnId,
    snapshotId: input.snapshotId,
    policyEpoch: input.policyEpoch,
    mode: "NEUTRAL",
    disclosure: "SYSTEM",
    outcome,
    utterances: [bare(refusalText(input.route, input.locale), "SYSTEM")],
  };
}

export function abstainEnvelope(input: { turnId: string; snapshotId: string; policyEpoch: number; locale: Locale; text?: string }): AnswerEnvelope {
  return {
    turnId: input.turnId,
    snapshotId: input.snapshotId,
    policyEpoch: input.policyEpoch,
    mode: "NEUTRAL",
    disclosure: "SYSTEM",
    outcome: "ABSTAIN",
    utterances: [bare(input.text ?? abstainLine(input.locale), "UNKNOWN")],
  };
}

function seal(envelope: AnswerEnvelope, pack: EvidencePack, locale: Locale, gapText = unknownLine(locale)): AnswerEnvelope {
  const checked = validateEnvelope(envelope, catalog(pack));
  if (checked.ok) return envelope;
  const drop = new Set<number>();
  let clipBad = false;
  for (const violation of checked.violations) {
    const match = /^utterances\.(\d+)/.exec(violation.path);
    if (match) drop.add(Number(match[1]));
    if (violation.path === "originalClip" || violation.path.startsWith("originalClip.")) clipBad = true;
  }
  const utterances = envelope.utterances.filter((_, index) => !drop.has(index));
  const grounded = utterances.filter((item) => item.kind === "DIRECT" || item.kind === "CORROBORATED");
  if (envelope.outcome === "ORIGINAL_PLAYBACK" && !clipBad && envelope.originalClip && utterances.length > 0) {
    const next: AnswerEnvelope = { ...envelope, utterances };
    const again = validateEnvelope(next, catalog(pack));
    if (again.ok) return next;
  }
  if (grounded.length === 0) return abstainEnvelope({ turnId: envelope.turnId, snapshotId: envelope.snapshotId, policyEpoch: envelope.policyEpoch, locale });
  const unknowns = utterances.filter((item) => item.kind === "UNKNOWN");
  const kept = unknowns.length > 0 ? [...grounded, unknowns[0]!] : [...grounded, bare(gapText, "UNKNOWN")];
  const partial: AnswerEnvelope = {
    turnId: envelope.turnId,
    snapshotId: envelope.snapshotId,
    policyEpoch: envelope.policyEpoch,
    mode: envelope.mode === "NEUTRAL" ? "MEMORIAL_TEXT" : envelope.mode,
    disclosure: "AI_REPRESENTATION",
    outcome: "PARTIAL",
    utterances: kept,
  };
  const partialCheck = validateEnvelope(partial, catalog(pack));
  if (partialCheck.ok) return partial;
  const answer: AnswerEnvelope = { ...partial, outcome: "ANSWER", utterances: grounded };
  const answerCheck = validateEnvelope(answer, catalog(pack));
  if (answerCheck.ok) return answer;
  return abstainEnvelope({ turnId: envelope.turnId, snapshotId: envelope.snapshotId, policyEpoch: envelope.policyEpoch, locale });
}

/**
 * Quote first (ADR 0016 §12): a committed answer gets its checked narrator sentences appended after the lines already
 * shown, so every earlier index, and the audio it names, stays the same. The whole envelope is validated again against
 * the pack. Null when the answer is not an answer, a narrator line is not grounded, or validation fails: the committed
 * answer then stands as it is.
 */
export function appendNarrator(envelope: AnswerEnvelope, pack: EvidencePack, lines: readonly AnswerLine[]): AnswerEnvelope | null {
  if (envelope.outcome !== "ANSWER" && envelope.outcome !== "PARTIAL") return null;
  const added = lines.map((line) => (line.paraphrase ? groundedUtterance(pack, line) : null));
  if (added.length === 0 || added.some((item) => item === null)) return null;
  const amended: AnswerEnvelope = { ...envelope, utterances: [...envelope.utterances, ...(added as VerifiedUtterance[])] };
  return validateEnvelope(amended, catalog(pack)).ok ? amended : null;
}

/**
 * Asking back: one sentence that names the stories and asks which is meant, citing each. Null when it does not validate
 * against the pack, and the turn then answers as usual.
 */
export function clarifyEnvelope(input: { turnId: string; snapshotId: string; policyEpoch: number; requestedMode: string; pack: EvidencePack; line: AnswerLine }): AnswerEnvelope | null {
  const said = groundedUtterance(input.pack, { ...input.line, paraphrase: true });
  if (!said) return null;
  const envelope: AnswerEnvelope = {
    turnId: input.turnId,
    snapshotId: input.snapshotId,
    policyEpoch: input.policyEpoch,
    mode: memorialMode(input.requestedMode),
    disclosure: "AI_REPRESENTATION",
    outcome: "CLARIFY",
    utterances: [said],
  };
  return validateEnvelope(envelope, catalog(input.pack)).ok ? envelope : null;
}

/** One line of an answer: a framed quote, or (paraphrase) a checked narrator sentence that cites its quotes. */
export type AnswerLine = { text: string; kind: "DIRECT" | "CORROBORATED"; claimIds: string[]; evidence: VerifiedProposition["evidence"]; paraphrase?: boolean };

export function answerEnvelope(input: {
  turnId: string;
  snapshotId: string;
  policyEpoch: number;
  requestedMode: string;
  locale: Locale;
  pack: EvidencePack;
  lines: AnswerLine[];
  gap: boolean;
  /** The composer's own sentence for what the stories do not tell, already checked. Absent: the fixed line. */
  gapText?: string;
  clipUnitId: string | null;
  highRisk: boolean;
  /** A written original with no audio times. The caption does not quote the note. */
  textClip?: boolean;
}): AnswerEnvelope {
  const base = { turnId: input.turnId, snapshotId: input.snapshotId, policyEpoch: input.policyEpoch };
  const spoken = input.lines.map((line) => groundedUtterance(input.pack, line)).filter((item): item is VerifiedUtterance => item !== null);
  const clipUnit = input.clipUnitId ? unitOf(input.pack, input.clipUnitId) : undefined;
  const clipReady = clipUnit && clipUnit.startMs != null && clipUnit.endMs != null && clipUnit.endMs > clipUnit.startMs;
  if (!clipReady && input.textClip && clipUnit && spoken.length === 0 && isUuid(clipUnit.assetId) && isUuid(clipUnit.segmentId)) {
    const playback: AnswerEnvelope = {
      ...base,
      mode: input.highRisk ? "ARCHIVE" : memorialMode(input.requestedMode),
      disclosure: "ORIGINAL_RECORDING",
      outcome: "ORIGINAL_PLAYBACK",
      utterances: [bare(archiveCaption(input.locale), "SYSTEM")],
      originalClip: { assetId: clipUnit.assetId, segmentId: clipUnit.segmentId, version: clipUnit.segmentVersion },
    };
    return seal(playback, input.pack, input.locale);
  }
  if (clipReady && clipUnit && spoken.length === 0) {
    const caption = bare(playbackCaption(input.locale), "SYSTEM");
    const originalClip: EvidenceRef = {
      assetId: clipUnit.assetId,
      segmentId: clipUnit.segmentId,
      version: clipUnit.segmentVersion,
      startMs: clipUnit.startMs as number,
      endMs: clipUnit.endMs as number,
    };
    const playback: AnswerEnvelope = {
      ...base,
      mode: input.highRisk ? "ARCHIVE" : memorialMode(input.requestedMode),
      disclosure: "ORIGINAL_RECORDING",
      outcome: "ORIGINAL_PLAYBACK",
      utterances: [caption],
      originalClip,
    };
    return seal(playback, input.pack, input.locale);
  }
  if (clipReady && clipUnit && spoken.length > 0) {
    const sample = input.lines[0]?.evidence[0];
    const quoted = sample ? refFor(input.pack, sample, true) : null;
    const originalClip: EvidenceRef = {
      ...(quoted ?? { assetId: clipUnit.assetId, segmentId: clipUnit.segmentId, version: clipUnit.segmentVersion }),
      startMs: clipUnit.startMs as number,
      endMs: clipUnit.endMs as number,
    };
    const playback: AnswerEnvelope = {
      ...base,
      mode: input.highRisk ? "ARCHIVE" : memorialMode(input.requestedMode),
      disclosure: "ORIGINAL_RECORDING",
      outcome: "ORIGINAL_PLAYBACK",
      utterances: spoken,
      originalClip,
    };
    const checked = validateEnvelope(playback, catalog(input.pack));
    if (checked.ok) return playback;
  }
  if (spoken.length === 0) return abstainEnvelope({ ...base, locale: input.locale });
  const conflict = visibleConflict(input.pack, input.lines);
  const closing = conflict ? disagreementSpeech(input.locale, conflict.relation) : input.gap ? (input.gapText ?? unknownLine(input.locale)) : null;
  if (closing) {
    return seal(
      {
        ...base,
        mode: memorialMode(input.requestedMode),
        disclosure: "AI_REPRESENTATION",
        outcome: "PARTIAL",
        utterances: [...spoken, bare(closing, "UNKNOWN")],
      },
      input.pack,
      input.locale,
      closing,
    );
  }
  return seal(
    {
      ...base,
      mode: memorialMode(input.requestedMode),
      disclosure: "AI_REPRESENTATION",
      outcome: "ANSWER",
      utterances: spoken,
    },
    input.pack,
    input.locale,
  );
}
