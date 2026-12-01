import type { EvidencePack, EvidenceUnit, Proposition } from "../../src/types";

export const ASSET = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const SEG = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const SEG_2 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
export const CLAIM = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
export const TURN = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
export const SNAP = "ffffffff-ffff-4fff-8fff-ffffffffffff";

export function unit(overrides: Partial<EvidenceUnit> & Pick<EvidenceUnit, "unitId" | "text">): EvidenceUnit {
  return {
    unitKind: "SEGMENT_WINDOW",
    segmentId: SEG,
    assetId: ASSET,
    segmentVersion: 1,
    claimIds: [],
    assertionKind: "SUBJECT_DIRECT",
    authoredBySubject: true,
    contributorRelation: null,
    sourceTitle: null,
    sourceDateText: null,
    timeFrom: null,
    timeTo: null,
    timePrecision: "DAY",
    startMs: null,
    endMs: null,
    score: 1,
    ranks: {},
    ...overrides,
  };
}

export function pack(units: EvidenceUnit[], extra: Partial<EvidencePack> = {}): EvidencePack {
  return { snapshotId: SNAP, units, claims: [], conflicts: [], tokenEstimate: 100, ...extra };
}

export function prop(overrides: Partial<Proposition> & Pick<Proposition, "text" | "support">): Proposition {
  return {
    id: "p1",
    kind: "DIRECT",
    claimIds: [],
    directQuote: true,
    ...overrides,
  };
}
