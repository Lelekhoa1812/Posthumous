import { redactRestricted, type RestrictedQuote } from "@posthumous/memory";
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
  audioWithheld?: boolean;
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
 *
 * `restricted` holds the quotes of RESTRICTED claims per segment. Their sentences are cut from the reloaded text,
 * and such a segment offers no original clip, because the recording still says them.
 */
export function attachSegments(
  units: FusionUnit[],
  segments: Map<string, SegmentRow>,
  restricted: ReadonlyMap<string, readonly RestrictedQuote[]> = new Map(),
): AttachedUnits {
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
      const quotes = restricted.get(segment.id);
      const safe = quotes ? redactRestricted(segment.native_text, quotes) : null;
      if (quotes && !safe) {
        hiddenSegmentDrops += 1;
        continue;
      }
      emitted.add(segment.id);
      group.push({
        ...unit,
        id: group.length === 0 ? unit.id : segment.id,
        claimIds: [...unit.claimIds],
        sourceSegmentIds: [...unit.sourceSegmentIds],
        ranks: { ...unit.ranks },
        text: safe ? safe.text : segment.native_text,
        contextHeader: quotes ? null : (segment.context_header ?? unit.contextHeader ?? null),
        assetId: segment.asset_id,
        segmentId: segment.id,
        segmentVersion: Number(segment.version),
        authoredBySubject: segment.authored_by_subject === true,
        startMs: quotes || segment.start_ms == null ? null : Number(segment.start_ms),
        endMs: quotes || segment.end_ms == null ? null : Number(segment.end_ms),
        ...(quotes ? { audioWithheld: true } : {}),
      });
    }
    if (group.length > 0) groups.push(group);
  }
  return { groups, hiddenSegmentDrops };
}

export type LeadFirstOptions<T = unknown> = {
  /** Keep all segments of the top N compact groups together in Pass 1 so short multi-segment records are not split past PACK_MAX. */
  preserveTopGroups?: number;
  /** Maximum total character length for a top group to remain intact in Pass 1 (default 1200). */
  maxGroupChars?: number;
  /** Also keep intact a compact group this returns true for, at any rank (a letter the question names by its title). */
  preserveGroup?: (group: readonly T[]) => boolean;
};

function wordSet(text: string): Set<string> {
  return new Set(text.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 2));
}

/**
 * Pack order for expanded windows. Pass 1 takes the segment of each ranked unit that best matches the query terms,
 * so the budget first buys breadth across sources. Pass 2 adds the remaining segments of each unit in rank order,
 * so a window's neighbouring context still comes along when the budget allows.
 * Ties keep source order. Term match uses folded whole words with inverse document frequency across groups, so
 * short tokens cannot match inside unrelated words and ubiquitous sign-off names cannot outweigh rare query terms.
 */
export function leadFirst<T extends { text: string; contextHeader?: string | null }>(
  groups: readonly T[][],
  terms: readonly string[],
  fold: (text: string) => string,
  opts: LeadFirstOptions<T> = {},
): T[] {
  const folded = [...new Set(terms.map((term) => fold(term)).filter((term) => term.length >= 2))];
  const groupWords = groups.map((group) =>
    group.map((draft) => wordSet(fold(draft.contextHeader ? `${draft.contextHeader}\n${draft.text}` : draft.text))),
  );
  const weights = new Map<string, number>();
  if (groups.length >= 3 && folded.length > 0) {
    for (const term of folded) {
      let df = 0;
      for (const segSets of groupWords) {
        if (segSets.some((set) => set.has(term))) df += 1;
      }
      weights.set(term, Math.log((groups.length + 1) / (df + 1)));
    }
  } else {
    for (const term of folded) weights.set(term, 1);
  }
  const score = (words: Set<string>): number => {
    if (folded.length === 0) return 0;
    let total = 0;
    for (const term of folded) {
      if (words.has(term)) total += weights.get(term) ?? 1;
    }
    return total;
  };
  const preserveTop = opts.preserveTopGroups ?? 0;
  const maxGroupChars = opts.maxGroupChars ?? 1_200;
  const leads: T[] = [];
  const rest: T[] = [];
  groups.forEach((group, groupIndex) => {
    if (group.length === 0) return;
    const segSets = groupWords[groupIndex]!;
    let best = 0;
    let bestScore = score(segSets[0]!);
    for (let i = 1; i < group.length; i += 1) {
      const value = score(segSets[i]!);
      if (value > bestScore) {
        best = i;
        bestScore = value;
      }
    }
    leads.push(group[best]!);
    const totalChars = group.reduce((sum, draft) => sum + draft.text.length, 0);
    const keepCompact = (groupIndex < preserveTop || opts.preserveGroup?.(group) === true) && group.length > 1 && totalChars <= maxGroupChars;
    group.forEach((draft, index) => {
      if (index === best) return;
      if (keepCompact) leads.push(draft);
      else rest.push(draft);
    });
  });
  return [...leads, ...rest];
}
