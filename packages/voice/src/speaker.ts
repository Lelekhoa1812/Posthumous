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
 * SpeechBrain ECAPA-TDNN `verify_batch` default (cosine 0.25 means "same speaker" on VoxCeleb).
 * This is a mismatch floor, not a likeness mark. A clone can clear 0.25 and still sound wrong.
 * The Borman bench proposes stricter per-provider cuts. One subject is not enough to replace this floor.
 */
export const SPEAKER_SIMILARITY_FLOOR = 0.25;

/**
 * How the gate folds probe cosines into pass or fail.
 * Today: the median must clear the fixed 0.25 floor.
 * The genuine cloud and the impostor list are on the evidence object.
 * Change this object to switch the rule. Call sites stay as they are.
 */
export interface SpeakerCriterionPolicy {
  /** Fold of the per-line cosines. The gate uses the median today. */
  aggregate: "median" | "min";
  /** `fixed` uses `floor`. `genuine_minimum` uses the lowest genuine held-out cosine. */
  floorSource: "fixed" | "genuine_minimum";
  floor: number;
  /** When true, the floor sits above every impostor cosine. Off today. */
  aboveImpostor: boolean;
}

export const SPEAKER_CRITERION_POLICY: SpeakerCriterionPolicy = {
  aggregate: "median",
  floorSource: "fixed",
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

export interface SpeakerCriterionDecision {
  speakerSimilarity: number | "not_measured";
  speakerCriterion: "pass" | "fail" | "not_measured";
  floor: number | null;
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

/**
 * Pass or fail for one set of probe cosines.
 * An empty score list is `not_measured`. The default policy is `SPEAKER_CRITERION_POLICY`.
 */
export function decideSpeakerCriterion(
  evidence: SpeakerCriterionEvidence,
  policy: SpeakerCriterionPolicy = SPEAKER_CRITERION_POLICY,
): SpeakerCriterionDecision {
  const scores = finite(evidence.perLineScores);
  if (scores.length === 0) {
    return { speakerSimilarity: "not_measured", speakerCriterion: "not_measured", floor: null };
  }
  const cloud = finite(evidence.genuineHeldOutCloud);
  const impostors = finite(evidence.impostorReference);
  let floor = policy.floor;
  if (policy.floorSource === "genuine_minimum" && cloud.length > 0) floor = lowest(cloud);
  if (policy.aboveImpostor && impostors.length > 0) floor = Math.max(floor, highest(impostors));
  const folded = policy.aggregate === "min" ? lowest(scores) : median(scores);
  const speakerSimilarity = round3(folded);
  return {
    speakerSimilarity,
    speakerCriterion: speakerSimilarity >= floor ? "pass" : "fail",
    floor,
  };
}
