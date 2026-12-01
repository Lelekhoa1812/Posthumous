/**
 * Scores one clip against reference audio of the same person.
 * The package does not ship a model. The bench, or a later adapter, supplies one.
 * `similarity` is cosine in that model's space. 1 is the same embedding.
 * `clip` and `reference` are the audio bytes the caller stored (the synthesiser mime for probes).
 */
export interface SpeakerVerifier {
  similarity(reference: readonly Uint8Array[], clip: Uint8Array): Promise<number>;
}

/**
 * Lower bound for a genuine floor. A held-out minimum below this is `reference_unstable`.
 * This number is not the pass mark.
 */
export const SPEAKER_SIMILARITY_FLOOR = 0.25;

/** Held-out recordings required before the person's floor stays within 0.05. Fewer recordings is `not_measured`. */
export const GENUINE_FLOOR_MIN_WINDOWS = 14;

/**
 * Every probe must clear the lowest genuine held-out window.
 * `floor` is the lower bound used when `floorSource` is `fixed`, and the bound a genuine minimum must clear.
 */
export interface SpeakerCriterionPolicy {
  /** Fold of the per-line cosines. The gate uses the lowest line. */
  aggregate: "median" | "min";
  /** `genuine_minimum` uses the lowest held-out window. `fixed` uses `floor`. */
  floorSource: "fixed" | "genuine_minimum";
  floor: number;
  /** When true, the floor also sits above every impostor cosine. */
  aboveImpostor: boolean;
}

export const SPEAKER_CRITERION_POLICY: SpeakerCriterionPolicy = {
  aggregate: "min",
  floorSource: "genuine_minimum",
  floor: SPEAKER_SIMILARITY_FLOOR,
  aboveImpostor: false,
};

export interface SpeakerCriterionEvidence {
  perLineScores: readonly number[];
  /** Cosines of genuine held-out clips against the same centroid. */
  genuineHeldOutCloud?: readonly number[];
  /** Cosines of other people against that centroid, when the bench has them. */
  impostorReference?: readonly number[];
}

export type SpeakerUnmeasuredReason = "too_few_windows" | "reference_unstable";

export interface SpeakerCriterionDecision {
  speakerSimilarity: number | "not_measured";
  speakerCriterion: "pass" | "fail" | "not_measured";
  floor: number | null;
  windowCount: number;
  reason: SpeakerUnmeasuredReason | null;
}

function median(xs: readonly number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function lowest(xs: readonly number[]): number {
  let value = xs[0] ?? 0;
  for (const item of xs) if (item < value) value = item;
  return value;
}

function highest(xs: readonly number[]): number {
  let value = xs[0] ?? 0;
  for (const item of xs) if (item > value) value = item;
  return value;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function finite(xs: readonly number[] | undefined): number[] {
  return (xs ?? []).filter((n) => Number.isFinite(n));
}

function unmeasured(
  windowCount: number,
  reason: SpeakerUnmeasuredReason | null,
  floor: number | null,
): SpeakerCriterionDecision {
  return { speakerSimilarity: "not_measured", speakerCriterion: "not_measured", floor, windowCount, reason };
}

/**
 * Pass or fail for one set of probe cosines.
 * A genuine floor with fewer than `GENUINE_FLOOR_MIN_WINDOWS` is `not_measured`.
 * A genuine minimum below `SPEAKER_SIMILARITY_FLOOR` is `reference_unstable`.
 */
export function decideSpeakerCriterion(
  evidence: SpeakerCriterionEvidence,
  policy: SpeakerCriterionPolicy = SPEAKER_CRITERION_POLICY,
): SpeakerCriterionDecision {
  const scores = finite(evidence.perLineScores);
  const cloud = finite(evidence.genuineHeldOutCloud);
  const impostors = finite(evidence.impostorReference);
  let floor = policy.floor;
  if (policy.floorSource === "genuine_minimum") {
    if (cloud.length < GENUINE_FLOOR_MIN_WINDOWS) return unmeasured(cloud.length, "too_few_windows", null);
    const genuine = lowest(cloud);
    if (genuine < SPEAKER_SIMILARITY_FLOOR) return unmeasured(cloud.length, "reference_unstable", round3(genuine));
    floor = genuine;
  }
  if (policy.aboveImpostor && impostors.length > 0) floor = Math.max(floor, highest(impostors));
  if (scores.length === 0) return unmeasured(cloud.length, null, round3(floor));
  const folded = policy.aggregate === "min" ? lowest(scores) : median(scores);
  const speakerSimilarity = round3(folded);
  const shownFloor = round3(floor);
  return {
    speakerSimilarity,
    speakerCriterion: speakerSimilarity >= shownFloor ? "pass" : "fail",
    floor: shownFloor,
    windowCount: cloud.length,
    reason: null,
  };
}
