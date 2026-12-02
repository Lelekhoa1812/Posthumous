/**
 * Scores one clip against reference audio of the same person.
 * The package does not ship a model. The bench, or a later adapter, supplies one.
 * `similarity` is cosine in that model's space. 1 is the same embedding.
 * `clip` and `reference` are the audio bytes the caller stored (the synthesiser mime for probes).
 * An implementation must leave `clip` out of the reference centroid when the same bytes appear in `reference`.
 */
export interface SpeakerVerifier {
  similarity(reference: readonly Uint8Array[], clip: Uint8Array): Promise<number>;
}

/**
 * Lower bound for a genuine floor. A held-out minimum below this is `reference_unstable`.
 * This number is not the pass mark.
 */
export const SPEAKER_SIMILARITY_FLOOR = 0.25;

/**
 * ADR 0011 amendment 2026-12-02: held-out windows of one probe line's length. Fewer windows of that length is `too_few_windows`.
 * The ADR gives a stable count of 25 to 71 windows by length without a per-length table. 25 is the lowest documented
 * count, so one hold of about 77 s (the top of the documented 35–77 s) reaches it for probe lines up to about 3 s.
 */
export const GENUINE_FLOOR_MIN_WINDOWS = 25;

/**
 * ADR 0011 amendment 2026-12-02 (probe lines): a probe line shorter than this is not judged for speaker likeness.
 * It is still scored for tone and round trip. ECAPA scores on very short audio are unstable (product owner decision).
 */
export const SPEAKER_MIN_PROBE_MS = 3000;

/**
 * Fewest probe lines of `SPEAKER_MIN_PROBE_MS` or more that must remain for a likeness decision.
 * Fewer than this is `not_measured` (`too_short_for_likeness`), never a pass.
 */
export const SPEAKER_MIN_LIKENESS_LINES = 1;

export type SpeakerUnmeasuredReason = "too_few_windows" | "reference_unstable" | "too_short_for_likeness";

/** One probe line: its length in milliseconds and its cosine to the reference centroid. */
export interface SpeakerLineScore {
  lengthMs: number;
  cosine: number;
}

export interface SpeakerCriterionDecision {
  /** Lowest probe cosine. `not_measured` when any line cannot be checked. */
  speakerSimilarity: number | "not_measured";
  speakerCriterion: "pass" | "fail" | "not_measured";
  /** Highest genuine floor across the judged line lengths (the strictest bar). Null when not measured before a floor exists. */
  floor: number | null;
  /** Smallest held-out window count across the judged line lengths. */
  windowCount: number;
  reason: SpeakerUnmeasuredReason | null;
  /** Indexes (into the `lines` argument) of lines shorter than `SPEAKER_MIN_PROBE_MS`. They are not judged for likeness. */
  excludedLineIndexes: number[];
}

function lowest(xs: readonly number[]): number {
  let value = xs[0] ?? 0;
  for (const item of xs) if (item < value) value = item;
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
  excludedLineIndexes: number[] = [],
): SpeakerCriterionDecision {
  return { speakerSimilarity: "not_measured", speakerCriterion: "not_measured", floor, windowCount, reason, excludedLineIndexes };
}

/**
 * Length-matched likeness rule (ADR 0011 amendments).
 * For each probe line, the floor is the lowest cosine of held-out windows of that line's own length, scored against the
 * same reference. A line passes when its cosine is at or above its own floor (rounded to three places, as the bench does).
 * One line under its floor fails. Too few windows of a length, or a genuine minimum under 0.25, is not measured.
 * Lines shorter than `SPEAKER_MIN_PROBE_MS` are excluded from this decision (ADR 0011 amendment 2026-12-02). If fewer than
 * `SPEAKER_MIN_LIKENESS_LINES` judged lines remain, the result is `not_measured` with `too_short_for_likeness`.
 * `windowsByLength` holds the held-out window cosines for each length. Each cosine must exclude the window itself from the reference.
 */
export function decideSpeakerCriterion(
  lines: readonly SpeakerLineScore[],
  windowsByLength: ReadonlyMap<number, readonly number[]>,
): SpeakerCriterionDecision {
  if (lines.length === 0) return unmeasured(0, null, null);
  const excludedLineIndexes = lines.flatMap((line, index) => (line.lengthMs < SPEAKER_MIN_PROBE_MS ? [index] : []));
  const judged = lines.filter((line) => line.lengthMs >= SPEAKER_MIN_PROBE_MS);
  if (judged.length < SPEAKER_MIN_LIKENESS_LINES) return unmeasured(0, "too_short_for_likeness", null, excludedLineIndexes);
  const lengths = [...new Set(judged.map((line) => line.lengthMs))];
  const floors = new Map<number, number>();
  let windowCount = Number.POSITIVE_INFINITY;
  for (const length of lengths) {
    const windows = finite(windowsByLength.get(length));
    windowCount = Math.min(windowCount, windows.length);
    if (windows.length < GENUINE_FLOOR_MIN_WINDOWS) return unmeasured(windows.length, "too_few_windows", null, excludedLineIndexes);
    const genuine = lowest(windows);
    if (genuine < SPEAKER_SIMILARITY_FLOOR) return unmeasured(windows.length, "reference_unstable", round3(genuine), excludedLineIndexes);
    floors.set(length, genuine);
  }
  let lowestScore = Number.POSITIVE_INFINITY;
  let failed = false;
  for (const line of judged) {
    if (!Number.isFinite(line.cosine)) return unmeasured(windowCount, null, null, excludedLineIndexes);
    const score = round3(line.cosine);
    const floor = round3(floors.get(line.lengthMs) ?? Number.POSITIVE_INFINITY);
    lowestScore = Math.min(lowestScore, score);
    if (score < floor) failed = true;
  }
  return {
    speakerSimilarity: round3(lowestScore),
    speakerCriterion: failed ? "fail" : "pass",
    floor: round3(Math.max(...lengths.map((length) => floors.get(length) ?? 0))),
    windowCount,
    reason: null,
    excludedLineIndexes,
  };
}
