import type { FusionUnit } from "./fusion";

export type SegmentRow = {
  id: string;
  native_text: string | null;
  context_header?: string | null;
  version: number;
  asset_id: string;
  authored_by_subject: boolean;
  start_ms: number | null;
  end_ms: number | null;
};

export type Draft = FusionUnit & {
  assetId: string;
  segmentId: string;
  segmentVersion: number;
  startMs: number | null;
  endMs: number | null;
};

export type AttachedUnits = {
  /** One group per ranked unit that still has a visible segment. Drafts within a group keep source order. */
  groups: Draft[][];
  /** Source segments the viewer cannot read. Counted per segment. Their text never reaches the pack. */
  hiddenSegmentDrops: number;
};

/**
 * Expand each ranked unit into one draft per source segment. A SEGMENT_WINDOW joins several contiguous
 * segments (memory compile.ts), and verification quotes against each draft's own text, so every segment
 * is its own draft with its own id, version and offsets.
 *
 * Keys: the first draft of a unit keeps the unit id. Later drafts of that unit use their segment id, so
 * every pack entry has a unique `unitId` for citation lookup (verify.ts resolves citations by unitId).
 * A segment already emitted by a higher-ranked unit is skipped. Input order is rank order.
 */
export function attachSegments(units: FusionUnit[], segments: Map<string, SegmentRow>): AttachedUnits {
  const groups: Draft[][] = [];
  const emitted = new Set<string>();
  let hiddenSegmentDrops = 0;
  for (const unit of units) {
    const group: Draft[] = [];
    for (const segmentId of unit.sourceSegmentIds) {
      const segment = segments.get(segmentId);
      if (!segment) {
        hiddenSegmentDrops += 1;
        continue;
      }
      if (!segment.native_text || emitted.has(segment.id)) continue;
      emitted.add(segment.id);
      group.push({
        ...unit,
        id: group.length === 0 ? unit.id : segment.id,
        claimIds: [...unit.claimIds],
        sourceSegmentIds: [...unit.sourceSegmentIds],
        ranks: { ...unit.ranks },
        text: segment.native_text,
        contextHeader: segment.context_header ?? unit.contextHeader ?? null,
        assetId: segment.asset_id,
        segmentId: segment.id,
        segmentVersion: Number(segment.version),
        authoredBySubject: segment.authored_by_subject === true,
        startMs: segment.start_ms == null ? null : Number(segment.start_ms),
        endMs: segment.end_ms == null ? null : Number(segment.end_ms),
      });
    }
    if (group.length > 0) groups.push(group);
  }
  return { groups, hiddenSegmentDrops };
}

/**
 * Pack order for expanded windows. Pass 1 takes the segment of each ranked unit that best matches the query terms,
 * so the budget first buys breadth across sources. Pass 2 adds the remaining segments of each unit in rank order,
 * so a window's neighbouring context still comes along when the budget allows.
 * Ties keep source order. Term match is on folded text, so Vietnamese without diacritics still matches.
 */
export function leadFirst<T extends { text: string; contextHeader?: string | null }>(groups: readonly T[][], terms: readonly string[], fold: (text: string) => string): T[] {
  const folded = terms.map((term) => fold(term)).filter((term) => term.length >= 2);
  const score = (draft: T): number => {
    if (folded.length === 0) return 0;
    const haystack = fold(draft.contextHeader ? `${draft.contextHeader}\n${draft.text}` : draft.text);
    let hits = 0;
    for (const term of folded) if (haystack.includes(term)) hits += 1;
    return hits;
  };
  const leads: T[] = [];
  const rest: T[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    let best = 0;
    let bestScore = score(group[0]!);
    for (let i = 1; i < group.length; i += 1) {
      const value = score(group[i]!);
      if (value > bestScore) {
        best = i;
        bestScore = value;
      }
    }
    leads.push(group[best]!);
    group.forEach((draft, index) => {
      if (index !== best) rest.push(draft);
    });
  }
  return [...leads, ...rest];
}
