import type { FusionUnit } from "./fusion";

export type SegmentRow = {
  id: string;
  native_text: string | null;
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
