import type { PassageEmbedder } from "./embedder";
import type { CompiledUnit } from "./types";
import { quoteTouchesCut, redactRestricted, type Redaction, type RestrictedQuote } from "./redact";
import { estimateTokens, SEGMENT_MAX_TOKENS, TRANSCRIPT_MAX_TOKENS } from "./segment";
import { maxSensitivity, sha256NfcHex } from "./scope";

export type CompileSegment = {
  id: string;
  subjectId: string;
  assetId: string;
  seq: number;
  nativeText: string;
  /** Optional contextual header (e.g. preceding interviewer prompt or capture prompt). Never alters `nativeText`. */
  contextHeader?: string | null;
  reviewState: string;
  authoredBySubject: boolean;
  /** Asset metadata. Absent means the reviewed segment flag is the evidence. */
  authorship?: "SUBJECT" | "CONTRIBUTOR" | null;
  /** Segment-level sensitivity. Claims on the segment can raise it. */
  sensitivity?: string;
  audienceId: string | null;
  language: string | null;
  timeFrom: string | null;
  timeTo: string | null;
  kind: string;
  version: number;
};

export type CompileClaim = {
  id: string;
  subjectId: string;
  statement: string;
  /** Optional contextual header propagated onto the compiled CLAIM retrieval unit. */
  contextHeader?: string | null;
  reviewState: string;
  sensitivity: string;
  assertionKind: string;
  audienceId: string | null;
  language: string | null;
  timeFrom: string | null;
  timeTo: string | null;
  version: number;
  supportSegmentIds: string[];
  /** Quotes that place this claim inside its supporting segments. Needed to cut a restricted claim's words. */
  evidence?: ReadonlyArray<RestrictedQuote & { segmentId: string }>;
};

export type CompiledRetrievalUnit = CompiledUnit & {
  /** Contextual header stored in `retrieval_units.context_header`, indexed alongside verbatim `text`. */
  contextHeader: string | null;
};

function normaliseContextHeader(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned : null;
}

/** Combine an optional contextual header with verbatim unit text for embedding computation. */
export function embeddingTextForUnit(unit: { text: string; contextHeader?: string | null }): string {
  const header = normaliseContextHeader(unit.contextHeader);
  return header ? `${header}\n${unit.text}` : unit.text;
}

/** Embed compiled retrieval units with their contextual headers while keeping `unit.text` verbatim. */
export async function embedCompiledUnits(
  embed: PassageEmbedder,
  units: readonly { text: string; contextHeader?: string | null }[],
): Promise<number[][]> {
  if (units.length === 0) return [];
  return embed(units.map(embeddingTextForUnit), "passage");
}

function earlier(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a < b ? a : b;
}

function later(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

function windowKind(kind: string): CompiledUnit["unitKind"] {
  return kind === "CAPTURE_ANSWER" ? "CAPTURE_ANSWER" : "SEGMENT_WINDOW";
}

/** Subject letter, or subject speech in a recording. A contributor story is never subject-authored. */
export function segmentIsSubjectEvidence(segment: CompileSegment): boolean {
  return segment.authoredBySubject && segment.authorship !== "CONTRIBUTOR";
}

function claimCountsForSensitivity(claim: CompileClaim): boolean {
  return claim.reviewState === "APPROVED" || claim.reviewState === "RESTRICTED";
}

function sensitivityOf(segment: CompileSegment, claims: readonly CompileClaim[]): string {
  const linked = claims.filter(
    (claim) => claimCountsForSensitivity(claim) && claim.supportSegmentIds.includes(segment.id),
  );
  return maxSensitivity([segment.sensitivity ?? "NORMAL", ...linked.map((claim) => claim.sensitivity)]);
}

/**
 * A restricted claim hides its sentence, not only its own unit. A segment that cannot be stripped safely is left
 * out whole. Segments with no restricted claim are returned untouched, and so is the text of a segment whose own
 * sensitivity already keeps its window from listeners. `cuts` covers both, so claim units are filtered either way.
 */
function withoutRestrictedText(
  segments: readonly CompileSegment[],
  claims: readonly CompileClaim[],
): { segments: CompileSegment[]; cuts: Map<string, { original: string; cut: Redaction["cut"] }> } {
  const restricted = new Map<string, RestrictedQuote[]>();
  for (const claim of claims) {
    if (claim.reviewState !== "RESTRICTED") continue;
    for (const segmentId of claim.supportSegmentIds) {
      const quotes = (claim.evidence ?? []).filter((item) => item.segmentId === segmentId);
      const list = restricted.get(segmentId) ?? [];
      list.push(...(quotes.length > 0 ? quotes : [{ quote: null, start: null, end: null }]));
      restricted.set(segmentId, list);
    }
  }
  const cuts = new Map<string, { original: string; cut: Redaction["cut"] }>();
  const out: CompileSegment[] = [];
  for (const segment of segments) {
    const quotes = restricted.get(segment.id);
    if (!quotes) {
      out.push(segment);
      continue;
    }
    const safe = redactRestricted(segment.nativeText, quotes);
    cuts.set(segment.id, { original: segment.nativeText, cut: safe?.cut ?? [[0, segment.nativeText.length]] });
    // The header can repeat what the sentence said (an interviewer's question), so a cut segment keeps none.
    if (sensitivityOf(segment, claims) !== "NORMAL") out.push({ ...segment, contextHeader: null });
    else if (safe) out.push({ ...segment, nativeText: safe.text, contextHeader: null });
  }
  return { segments: out, cuts };
}

/** Approved segments become windows under the token cap. Approved claims become their own units. */
export function compileRetrievalUnits(input: { segments: readonly CompileSegment[]; claims: readonly CompileClaim[] }): CompiledRetrievalUnit[] {
  const sorted = [...input.segments].sort((a, b) => a.assetId.localeCompare(b.assetId) || a.seq - b.seq);
  const { segments, cuts } = withoutRestrictedText(sorted, input.claims);
  const units: CompiledRetrievalUnit[] = [];
  let batch: CompileSegment[] = [];
  const flush = () => {
    if (batch.length === 0) return;
    const first = batch[0]!;
    const text = batch.map((segment) => segment.nativeText).join("\n\n");
    const contextHeader = normaliseContextHeader(first.contextHeader);
    units.push({
      unitKind: windowKind(first.kind),
      sourceSegmentIds: batch.map((segment) => segment.id),
      claimIds: [],
      text,
      contextHeader,
      textSha256: sha256NfcHex(embeddingTextForUnit({ text, contextHeader })),
      sensitivity: maxSensitivity(batch.map((segment) => sensitivityOf(segment, input.claims))),
      language: first.language,
      audienceId: first.audienceId,
      timeFrom: batch.reduce<string | null>((acc, segment) => earlier(acc, segment.timeFrom), null),
      timeTo: batch.reduce<string | null>((acc, segment) => later(acc, segment.timeTo), null),
      authoredBySubject: batch.every((segment) => segmentIsSubjectEvidence(segment)),
    });
    batch = [];
  };
  for (const segment of segments) {
    if (segment.reviewState !== "APPROVED") continue;
    const prev = batch[batch.length - 1];
    const contiguous = prev != null && prev.assetId === segment.assetId && segment.seq === prev.seq + 1;
    const sameShape =
      prev != null &&
      prev.kind === segment.kind &&
      prev.audienceId === segment.audienceId &&
      segmentIsSubjectEvidence(prev) === segmentIsSubjectEvidence(segment) &&
      sensitivityOf(prev, input.claims) === sensitivityOf(segment, input.claims) &&
      prev.language === segment.language &&
      normaliseContextHeader(prev.contextHeader) === normaliseContextHeader(segment.contextHeader);
    const maxTokens = segment.kind === "UTTERANCE" ? TRANSCRIPT_MAX_TOKENS : SEGMENT_MAX_TOKENS;
    const joined = prev ? estimateTokens(`${batch.map((item) => item.nativeText).join("\n\n")}\n\n${segment.nativeText}`) : 0;
    if (!prev || !contiguous || !sameShape || joined > maxTokens) flush();
    batch.push(segment);
  }
  flush();
  for (const claim of input.claims) {
    if (claim.reviewState !== "APPROVED") continue;
    const support = claim.supportSegmentIds.filter((id) => {
      if (!segments.some((segment) => segment.id === id && segment.reviewState === "APPROVED")) return false;
      const removed = cuts.get(id);
      if (!removed) return true;
      // The statement restates its quote: a claim drawn from cut words would bring them back.
      const quotes = (claim.evidence ?? []).filter((item) => item.segmentId === id);
      return quotes.length > 0 && !quotes.some((item) => quoteTouchesCut(removed.original, item.quote, removed.cut));
    });
    if (support.length === 0) continue;
    const supportSegments = support
      .map((id) => segments.find((segment) => segment.id === id))
      .filter((segment): segment is CompileSegment => segment != null);
    const contextHeader =
      normaliseContextHeader(claim.contextHeader) ??
      supportSegments.map((segment) => normaliseContextHeader(segment.contextHeader)).find((header) => header != null) ??
      null;
    units.push({
      unitKind: "CLAIM",
      sourceSegmentIds: support,
      claimIds: [claim.id],
      text: claim.statement,
      contextHeader,
      textSha256: sha256NfcHex(embeddingTextForUnit({ text: claim.statement, contextHeader })),
      sensitivity: maxSensitivity([claim.sensitivity]),
      language: claim.language,
      audienceId: claim.audienceId,
      timeFrom: claim.timeFrom,
      timeTo: claim.timeTo,
      authoredBySubject: claim.assertionKind === "SUBJECT_DIRECT" && supportSegments.every((segment) => segmentIsSubjectEvidence(segment)),
    });
  }
  return units;
}

export function checkSnapshotIntegrity(
  units: readonly CompiledUnit[],
  input: {
    subjectId: string;
    segments: readonly CompileSegment[];
    claims: readonly CompileClaim[];
    embeddingCount: number;
  },
): { ok: boolean; failures: string[] } {
  const failures = new Set<string>();
  const segments = new Map(input.segments.map((segment) => [segment.id, segment]));
  const claims = new Map(input.claims.map((claim) => [claim.id, claim]));
  if (input.embeddingCount !== units.length) failures.add("embedding_count");
  for (const unit of units) {
    if (unit.sourceSegmentIds.length === 0) failures.add("empty_unit");
    for (const segmentId of unit.sourceSegmentIds) {
      const segment = segments.get(segmentId);
      if (!segment || segment.subjectId !== input.subjectId) {
        failures.add("segment_missing");
        continue;
      }
      if (segment.reviewState === "REJECTED") failures.add("rejected_content");
      else if (segment.reviewState === "RESTRICTED") failures.add("restricted_content");
      else if (segment.reviewState !== "APPROVED") failures.add("segment_not_approved");
    }
    const source = unit.sourceSegmentIds.map((id) => segments.get(id)).filter((segment) => segment != null);
    if (unit.authoredBySubject && source.some((segment) => !segment.authoredBySubject)) failures.add("authored_flag");
    for (const claimId of unit.claimIds) {
      const claim = claims.get(claimId);
      if (!claim || claim.subjectId !== input.subjectId) {
        failures.add("claim_missing");
        continue;
      }
      if (claim.sensitivity === "HIGH_RISK" && claim.reviewState === "RESTRICTED") failures.add("high_risk_restricted");
      if (claim.reviewState === "REJECTED") failures.add("rejected_content");
      else if (claim.reviewState === "RESTRICTED") failures.add("restricted_content");
      else if (claim.reviewState !== "APPROVED") failures.add("claim_not_approved");
      const support = new Set(claim.supportSegmentIds);
      const approvedSupport = unit.sourceSegmentIds.some((id) => {
        const segment = segments.get(id);
        return support.has(id) && segment?.reviewState === "APPROVED" && segment.subjectId === input.subjectId;
      });
      if (!approvedSupport) failures.add("claim_missing_support");
    }
  }
  const list = [...failures];
  return { ok: list.length === 0, failures: list };
}
