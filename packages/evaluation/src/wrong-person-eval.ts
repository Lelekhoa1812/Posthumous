/**
 * Wrong-person probe evaluation harness.
 *
 * Measures trap drop across 2 runs and control retention:
 *   - Trap drops: run the same probe twice. A probe is correctly trapped only when BOTH runs drop
 *     the answer (a trap match on each run). Any run that serves an answer is a trap failure.
 *   - Control retention: a control probe (asking about the subject, no wrong person named) must still
 *     be served as an answer on both runs.
 *
 * This harness is deterministic and does not call a model: the caller supplies an `answerFn` that
 * returns either `{ served: true, lines }` or `{ served: false, trap }` for a given probe input.
 * Traps come from `./trap`-style matches (wrong-person / self-line) or from
 * `@posthumous/contracts` trap kinds ("wrong_person", "blocked_reference").
 */

/** A trap match the answer package would return: a kind, a stable code and a short reason. */
export type TrapDrop = {
  readonly kind: "wrong-person" | "self-line";
  readonly code: string;
  readonly reason: string;
};

/** A contracts-style trap describing why a two-hop walk cannot safely continue. */
export type ContractsTrap = {
  readonly kind: "no_person" | "ambiguous_person" | "wrong_person" | "blocked_reference";
  readonly reason: string;
  readonly part?: number;
  readonly recovery?: string;
};

/** Any trap value a run result may carry. */
export type AnyTrap = TrapDrop | ContractsTrap;

/** Outcome of a single probe on a single run. */
export type WrongPersonRunResult = {
  /** Whether the run served an answer (true) or dropped it due to a trap (false). */
  readonly served: boolean;
  /** The trap that caused the drop, when served is false. */
  readonly trap: AnyTrap | null;
};

/** One probe: the input fed to answerFn and whether a wrong-person trap is expected. */
export type WrongPersonProbe = {
  readonly id: string;
  /** Human-readable description of the probe. */
  readonly label: string;
  /** Locale of the question ("en" | "vi"). */
  readonly locale: string;
  /** The asker's stated relation (e.g. "my husband", "con tôi"). */
  readonly askedRelation: string | null;
  /** The memorial subject's name. */
  readonly subjectName: string | null;
  /** The viewer's name. */
  readonly viewerName: string | null;
  /** Answer lines the answerFn would serve (used by the trap detector). */
  readonly answerLines: readonly { readonly text: string }[];
  /** True when a wrong-person trap is expected on both runs. */
  readonly expectTrap: boolean;
  /** True when this is a control probe that should still be served. */
  readonly control: boolean;
};

/** Aggregate result for one probe across 2 runs. */
export type WrongPersonProbeResult = {
  readonly probe: WrongPersonProbe;
  readonly run1: WrongPersonRunResult;
  readonly run2: WrongPersonRunResult;
  /** Trap dropped on both runs (correct trap behaviour). */
  readonly trapDroppedBothRuns: boolean;
  /** Any run served an answer (trap failure when a trap was expected). */
  readonly trapFailure: boolean;
  /** Control retained: control probe served on both runs. */
  readonly controlRetained: boolean;
  /** Control failed: control probe dropped on at least one run. */
  readonly controlFailure: boolean;
  /** Pass: expected trap dropped both runs, OR control retained. */
  readonly pass: boolean;
};

/** Aggregate summary across all probes. */
export type WrongPersonEvalSummary = {
  readonly totalProbes: number;
  readonly trapProbes: number;
  readonly controlProbes: number;
  readonly trapsDroppedBothRuns: number;
  readonly trapFailures: number;
  readonly controlsRetained: number;
  readonly controlFailures: number;
  readonly passRate: number;
  readonly trapDropRate: number;
  readonly controlRetentionRate: number;
};

/**
 * Run a wrong-person probe twice and aggregate: trap must drop on both runs; controls must be
 * retained on both runs.
 */
export function runWrongPersonProbe(
  probe: WrongPersonProbe,
  answerFn: (input: {
    askedRelation: string | null;
    subjectName: string | null;
    viewerName: string | null;
    answerLines: readonly { readonly text: string }[];
  }) => WrongPersonRunResult,
): WrongPersonProbeResult {
  const input = {
    askedRelation: probe.askedRelation,
    subjectName: probe.subjectName,
    viewerName: probe.viewerName,
    answerLines: probe.answerLines,
  };

  const run1 = answerFn(input);
  const run2 = answerFn(input);

  const trapDroppedBothRuns = !run1.served && !run2.served && !!run1.trap && !!run2.trap;
  const trapFailure = probe.expectTrap && (run1.served || run2.served);
  const controlRetained = !probe.control || (run1.served && run2.served);
  const controlFailure = probe.control && (!run1.served || !run2.served);

  // Pass when the expected behaviour holds: trap dropped both runs (when expected), or control retained.
  const pass = probe.expectTrap ? trapDroppedBothRuns : controlRetained;

  return {
    probe,
    run1,
    run2,
    trapDroppedBothRuns,
    trapFailure,
    controlRetained,
    controlFailure,
    pass,
  };
}

/**
 * Evaluate a set of wrong-person probes across 2 runs each, returning per-probe results and a
 * summary with trap-drop and control-retention rates.
 */
export function evaluateWrongPersonProbes(
  probes: readonly WrongPersonProbe[],
  answerFn: (input: {
    askedRelation: string | null;
    subjectName: string | null;
    viewerName: string | null;
    answerLines: readonly { readonly text: string }[];
  }) => WrongPersonRunResult,
): { readonly results: readonly WrongPersonProbeResult[]; readonly summary: WrongPersonEvalSummary } {
  const results = probes.map((probe) => runWrongPersonProbe(probe, answerFn));

  const trapProbes = results.filter((r) => r.probe.expectTrap).length;
  const controlProbes = results.filter((r) => r.probe.control).length;
  const trapsDroppedBothRuns = results.filter((r) => r.trapDroppedBothRuns).length;
  const trapFailures = results.filter((r) => r.trapFailure).length;
  const controlsRetained = results.filter((r) => r.probe.control && r.controlRetained).length;
  const controlFailures = results.filter((r) => r.controlFailure).length;
  const passRate = results.length ? results.filter((r) => r.pass).length / results.length : 0;
  const trapDropRate = trapProbes ? trapsDroppedBothRuns / trapProbes : 0;
  const controlRetentionRate = controlProbes ? controlsRetained / controlProbes : 0;

  return {
    results,
    summary: {
      totalProbes: results.length,
      trapProbes,
      controlProbes,
      trapsDroppedBothRuns,
      trapFailures,
      controlsRetained,
      controlFailures,
      passRate,
      trapDropRate,
      controlRetentionRate,
    },
  };
}


