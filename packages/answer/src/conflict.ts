import { kinLabel } from "./frames";
import { fold } from "./text";
import { conflictBridge, disagreementLine } from "./templates";
import type { EvidencePack, EvidenceUnit, PackedClaim, VerifiedProposition } from "./types";

type SideLine = { claimIds: readonly string[]; evidence: readonly { unitId: string; quote?: string }[] };

function claimOf(pack: EvidencePack, claimId: string): PackedClaim | undefined {
  return pack.claims.find((claim) => claim.claimId === claimId);
}

function quoteInUnit(claim: PackedClaim | undefined, unit: EvidenceUnit): string | null {
  const statement = claim?.statement.trim();
  if (!statement || !unit.text.includes(statement)) return null;
  return statement;
}

/** A visible unit for this claim. Date fields are not read. */
export function unitForClaim(pack: EvidencePack, claimId: string): EvidenceUnit | null {
  const claim = claimOf(pack, claimId);
  const listed = pack.units.filter((unit) => unit.claimIds.includes(claimId) || (claim ? claim.segmentIds.includes(unit.segmentId) : false));
  return listed.find((unit) => quoteInUnit(claim, unit)) ?? listed[0] ?? null;
}

function covers(pack: EvidencePack, lines: readonly SideLine[], claimId: string): boolean {
  if (lines.some((line) => line.claimIds.includes(claimId))) return true;
  const statement = claimOf(pack, claimId)?.statement.trim();
  if (!statement) return false;
  return lines.some((line) => line.evidence.some((item) => {
    const quote = item.quote?.trim() ?? "";
    return quote.length > 0 && (quote === statement || quote.includes(statement));
  }));
}

/** Both claims of a conflict have a visible unit, and the answer already shows both. */
export function visibleConflict(pack: EvidencePack, lines: readonly SideLine[]): { relation: string | null } | null {
  for (const [left, right] of pack.conflicts) {
    const unitLeft = unitForClaim(pack, left);
    const unitRight = unitForClaim(pack, right);
    if (!unitLeft || !unitRight || !covers(pack, lines, left) || !covers(pack, lines, right)) continue;
    const contributor = unitLeft.authoredBySubject ? unitRight : unitLeft;
    return { relation: contributor.authoredBySubject ? null : contributor.contributorRelation };
  }
  return null;
}

export function disagreementSpeech(locale: "en" | "vi", relation: string | null): string {
  return disagreementLine(locale, kinLabel(locale, relation));
}

export function conflictSpeech(locale: "en" | "vi", relation: string | null): string {
  return conflictBridge(locale, kinLabel(locale, relation));
}

/** Unit ids on either side of a conflict whose both units are in the pack. */
export function conflictUnitIds(pack: EvidencePack): Set<string> {
  const ids = new Set<string>();
  for (const [left, right] of pack.conflicts) {
    const unitLeft = unitForClaim(pack, left);
    const unitRight = unitForClaim(pack, right);
    if (!unitLeft || !unitRight) continue;
    ids.add(unitLeft.unitId);
    ids.add(unitRight.unitId);
  }
  return ids;
}

function nextId(props: readonly VerifiedProposition[]): string {
  const used = props.map((item) => Number(/^p(\d+)$/.exec(item.id)?.[1] ?? 0));
  return `p${Math.max(0, ...used) + 1}`;
}

/** True when the question asks which of two records is the single truth. */
export function asksSingleTruth(question: string): boolean {
  const q = fold(question);
  if (q.includes("single truth") || q.includes("su that duy nhat")) return true;
  if (q.includes("sự thật duy nhất")) return true;
  // Two years offered as the choice ("1948 or 1949"). A question that orders two dated events ("which came first, the
  // 2009 card or the 2021 lemon tree") also has which, or and a year, but asks nothing about disputed records.
  if (/\b(19|20)\d{2}\b,?\s+or\s+(19|20)\d{2}\b/.test(q)) return true;
  if (/\b(19|20)\d{2}\b\s+hay\s+(19|20)\d{2}\b/.test(q)) return true;
  return false;
}

/**
 * Keep every visible side of a conflict. A newer date does not replace the other side.
 * Existing lines stay in their order. A missing side is appended. Dates are not compared.
 */
function subjectFirst(props: readonly VerifiedProposition[]): VerifiedProposition[] {
  return [...props].sort((left, right) => {
    const rank = (item: VerifiedProposition) => (item.kind === "DIRECT" ? 0 : item.kind === "CORROBORATED" ? 1 : 2);
    return rank(left) - rank(right);
  });
}

/**
 * P3-6. A conflict is surfaced only when the question asks which record is the single truth.
 * A plain question (for example "When were you born?") answers with the planned claim alone, and
 * never shows a cousin's dispute about the same predicate.
 */
export function includeConflictSides(pack: EvidencePack, props: readonly VerifiedProposition[], question = ""): VerifiedProposition[] {
  const next = [...props];
  if (!asksSingleTruth(question)) return subjectFirst(next);
  for (const [left, right] of pack.conflicts) {
    const hasLeft = covers(pack, next, left);
    const hasRight = covers(pack, next, right);
    if (hasLeft === hasRight) continue;
    for (const claimId of [left, right]) {
      if (covers(pack, next, claimId)) continue;
      const claim = claimOf(pack, claimId);
      const unit = unitForClaim(pack, claimId);
      const other = claimId === left ? unitForClaim(pack, right) : unitForClaim(pack, left);
      if (!claim || !unit || !other) continue;
      const quote = quoteInUnit(claim, unit);
      if (!quote) continue;
      const at = unit.text.indexOf(quote);
      next.push({
        id: nextId(next),
        text: quote,
        kind: unit.authoredBySubject ? "DIRECT" : "CORROBORATED",
        claimIds: [claimId],
        directQuote: true,
        translated: false,
        evidence: [{
          unitId: unit.unitId,
          segmentId: unit.segmentId,
          assetId: unit.assetId,
          version: unit.segmentVersion,
          charStart: at,
          charEnd: at + quote.length,
          quote,
        }],
      });
    }
  }
  return subjectFirst(next);
}

const plainWords = (text: string) => ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * Drops a line that another line already says word for word. The same sentence is often kept twice in the record (a
 * recording and the letter it was read from), and a person does not say it twice. Only the contained line goes, so no
 * fact is lost, and only within one kind: her own words never give way to someone else quoting them.
 */
export function dropRepeatedLines(props: readonly VerifiedProposition[]): VerifiedProposition[] {
  const words = props.map((prop) => plainWords(prop.text));
  return props.filter((prop, index) => !props.some((other, at) =>
    at !== index && other.kind === prop.kind && words[index]!.trim() !== "" && words[at]!.includes(words[index]!) && (words[at] !== words[index] || at < index),
  ));
}
