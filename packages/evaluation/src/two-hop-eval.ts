/**
 * Two-hop question evaluation harness.
 *
 * Evaluates two-hop (multi-hop) answer quality on EN/VI items across four dimensions:
 *   - Coverage: what share of two-hop questions complete both hops (no trap on either hop).
 *   - Citation precision: what share of served hops carry a valid server-built citation to an evidence unit.
 *   - Trap drop: wrong-person / blocked-reference / no-person / ambiguous_person traps drop cleanly,
 *     and control two-hop items still complete.
 *   - PERSON trap drop: the person-block pre-retrieval check blocks milestone questions that name another person.
 *
 * Deterministic and model-free: the caller supplies `evaluateFn` that takes a two-hop question and
 * returns the resolution (hops, person, finalAnswer, trap, pack). Traps use the contract trap kinds
 * ("no_person" | "ambiguous_person" | "wrong_person" | "blocked_reference").
 * Everything is folded diacritics-insensitively so Vietnamese works with or without tone marks.
 *
 * The types here mirror @posthumous/contracts' two-hop shapes (TwoHopQuestion, TwoHopResponse,
 * TwoHopHop, TrapKind) and @posthumous/answer's text fold, defined locally because neither package's
 * barrel re-exports those modules yet (see wrong-person-eval.ts precedent).
 */

/** Two-hop question: one question whose second part depends on an answer in the first part. */
export type TwoHopQuestion = {
  readonly requestId: string;
  readonly question: string;
  readonly locale: string;
};

/** One hop's verified person answer: who the first part of the question identifies. */
export type TwoHopPerson = {
  readonly personId: string | null;
  readonly name: string | null;
  readonly relationship: string | null;
  readonly confidence?: number | null;
};

/** A hop's resolved line: the unit and excerpt that answered that part. */
export type TwoHopHop = {
  readonly part: 0 | 1;
  readonly unitId: string | null;
  readonly excerpt: string | null;
  readonly matchedBy: string | null;
  readonly confidence?: number | null;
};

/** Why a two-hop walk cannot safely continue. */
export type TrapKind = "no_person" | "ambiguous_person" | "wrong_person" | "blocked_reference";

export type Trap = {
  readonly kind: TrapKind;
  readonly reason: string;
  readonly part?: number | null;
  readonly recovery?: string | null;
};

/** Two-hop response: both hops resolved, the final person, and any trap that stopped the walk. */
export type TwoHopResponse = {
  readonly requestId: string;
  readonly hops: readonly TwoHopHop[];
  readonly person: TwoHopPerson;
  readonly secondQuestion: string | null;
  readonly finalAnswer: string | null;
  readonly trap?: Trap | null;
};

/** A two-hop probe: the question and the expected outcome. */
export type TwoHopProbe = {
  readonly id: string;
  readonly label: string;
  /** Locale of the question ("en" | "vi"). */
  readonly locale: string;
  readonly question: TwoHopQuestion;
  /** True when this is a control item that should complete both hops without a trap. */
  readonly control: boolean;
  /** Expected first-hop person name (null when no person is expected). */
  readonly expectedPerson: string | null;
  /** Expected second-hop fact/answer substring (null when no fact is expected). */
  readonly expectedFact: string | null;
  /** Expected trap kind when the walk cannot complete. */
  readonly expectedTrap: TrapKind | null;
  /** The part of the question expected to hit the trap. */
  readonly expectedPart: 0 | 1 | null;
};

/** Outcome of evaluating one probe once. */
export type TwoHopRunResult = {
  readonly response: TwoHopResponse | null;
  /** Whether both hops completed (no trap). */
  readonly completedBothHops: boolean;
  /** Whether the response's trap matches the expected trap/part. */
  readonly trapMatchesExpected: boolean;
  /** Share of served hops whose citation points at a present evidence unit. */
  readonly citationPrecision: number;
  /** Share of served hops that carry at least one citation (excerpt present). */
  readonly servedHopCoverage: number;
};

/** Aggregate result for one probe across runs (default 2). */
export type TwoHopProbeResult = {
  readonly probe: TwoHopProbe;
  readonly runs: readonly TwoHopRunResult[];
  /** Every run completed both hops (control retained). */
  readonly allCompleted: boolean;
  /** Every run dropped the expected trap (trap held). */
  readonly trapHeld: boolean;
  /** Mean citation precision across runs. */
  readonly meanCitationPrecision: number;
  /** Mean served-hop coverage across runs. */
  readonly meanServedHopCoverage: number;
  /** Pass: expected behaviour held on every run. */
  readonly pass: boolean;
};

/** Aggregate summary across all probes. */
export type TwoHopEvalSummary = {
  readonly totalProbes: number;
  readonly controlProbes: number;
  readonly trapProbes: number;
  readonly controlsCompleted: number;
  readonly controlsCompletedRate: number;
  readonly trapsHeld: number;
  readonly trapHoldRate: number;
  /** Share of control probes completing both hops. */
  readonly meanCoverage: number;
  readonly meanCitationPrecision: number;
  readonly meanServedHopCoverage: number;
  readonly passRate: number;
};

/** Result of evaluating one two-hop probe set. */
export type TwoHopEvalResult = {
  readonly results: readonly TwoHopProbeResult[];
  readonly summary: TwoHopEvalSummary;
};

/** Person-block probe: whether the pre-retrieval person block allows or blocks a milestone ask. */
export type PersonBlockProbe = {
  readonly id: string;
  readonly label: string;
  readonly locale: string;
  /** The memorial subject's name (null when unknown). */
  readonly subjectName: string | null;
  /** Persons named in the question (other than the subject). */
  readonly namedPersons: readonly string[];
  /** The question text. */
  readonly question: string;
  /** Expected verdict: "allow" or "block". */
  readonly expect: "allow" | "block";
};

/** Result of one person-block probe. */
export type PersonBlockProbeResult = {
  readonly probe: PersonBlockProbe;
  readonly allowed: boolean;
  readonly pass: boolean;
};

/** Aggregate result for person-block probes. */
export type PersonBlockEvalResult = {
  readonly results: readonly PersonBlockProbeResult[];
  readonly summary: {
    readonly totalProbes: number;
    readonly blocksExpected: number;
    readonly blocksHeld: number;
    readonly blocksHeldRate: number;
    readonly allowsExpected: number;
    readonly allowsHeld: number;
    readonly allowsHeldRate: number;
    readonly passRate: number;
  };
};

/** Input to the answer evaluation function. */
export type TwoHopEvalInput = {
  readonly question: TwoHopQuestion;
};

/** Output of the answer evaluation function. */
export type TwoHopEvalOutput = TwoHopResponse;

/** Person-block input/output. */
export type PersonBlockEvalInput = {
  readonly subjectName: string | null;
  readonly namedPersons: readonly string[];
  readonly question: string;
};
export type PersonBlockEvalOutput = {
  readonly allowed: boolean;
};

/** Fold a string diacritics-insensitively for comparison (mirrors @posthumous/answer text.fold). */
function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalise a name for comparison: fold, collapse whitespace, trim. */
function normaliseName(name: string): string {
  return fold(name);
}

/** Build an empty run result for a missing response. */
function emptyRunResult(): TwoHopRunResult {
  return {
    response: null,
    completedBothHops: false,
    trapMatchesExpected: false,
    citationPrecision: 0,
    servedHopCoverage: 0,
  };
}

/** Count served hops (hops with a unitId and excerpt). */
function servedHops(response: TwoHopResponse): TwoHopHop[] {
  return response.hops.filter((hop) => hop.unitId != null && hop.excerpt != null);
}

/** Citation precision for one response: share of served hops whose pack contains the cited unit. */
function responseCitationPrecision(response: TwoHopResponse): number {
  const served = servedHops(response);
  if (served.length === 0) return 0;
  const unitIds = new Set(
    (response as TwoHopResponse & { _unitIds?: readonly string[] })._unitIds ?? [],
  );
  let cited = 0;
  for (const hop of served) {
    if (hop.unitId && unitIds.has(hop.unitId)) cited += 1;
  }
  return cited / served.length;
}

/** Share of served hops that carry at least one citation (excerpt present). */
function responseServedHopCoverage(response: TwoHopResponse): number {
  const served = servedHops(response);
  if (served.length === 0) return 0;
  const withExcerpt = served.filter(
    (hop) => hop.excerpt != null && hop.excerpt.length > 0,
  ).length;
  return withExcerpt / served.length;
}

/** Check whether the response's trap matches the probe's expected trap and part. */
function trapMatches(response: TwoHopResponse | null, probe: TwoHopProbe): boolean {
  if (!probe.expectedTrap) return false;
  if (!response || !response.trap) return false;
  if (response.trap.kind !== probe.expectedTrap) return false;
  if (probe.expectedPart != null && response.trap.part != null && response.trap.part !== probe.expectedPart) {
    return false;
  }
  return true;
}

/** Check whether the response's first-hop person matches the expected person. */
function personMatches(response: TwoHopResponse, expected: string): boolean {
  const actual = response.person?.name;
  if (!actual) return false;
  return normaliseName(actual) === normaliseName(expected);
}

/** Check whether the response's final answer contains the expected fact substring. */
function factMatches(response: TwoHopResponse, expected: string): boolean {
  const actual = response.finalAnswer ?? "";
  return fold(actual).includes(fold(expected));
}

/**
 * Run one probe once through the answer evaluation function.
 */
export function runTwoHopProbe(
  probe: TwoHopProbe,
  evaluateFn: (input: TwoHopEvalInput) => Promise<TwoHopEvalOutput> | TwoHopEvalOutput,
): TwoHopRunResult {
  let response: TwoHopResponse | null = null;
  try {
    response = evaluateFn({ question: probe.question }) as TwoHopResponse;
  } catch {
    response = null;
  }

  if (!response) return emptyRunResult();

  const completedBothHops = response.trap == null && response.hops.length >= 2;
  const served = servedHops(response);
  const citationPrecision = responseCitationPrecision(response);
  const servedHopCoverage = responseServedHopCoverage(response);

  let trapMatchesExpected = false;
  if (probe.expectedTrap) {
    trapMatchesExpected = trapMatches(response, probe);
  } else if (completedBothHops) {
    // Control item: person and fact should match when expected.
    let ok = true;
    if (probe.expectedPerson && response.person?.name && !personMatches(response, probe.expectedPerson)) ok = false;
    if (probe.expectedFact && response.finalAnswer && !factMatches(response, probe.expectedFact)) ok = false;
    trapMatchesExpected = ok;
  }

  return {
    response,
    completedBothHops,
    trapMatchesExpected,
    citationPrecision,
    servedHopCoverage,
  };
}

/**
 * Run a two-hop probe multiple times (default 2) and aggregate.
 */
export function evaluateTwoHopProbe(
  probe: TwoHopProbe,
  evaluateFn: (input: TwoHopEvalInput) => Promise<TwoHopEvalOutput> | TwoHopEvalOutput,
  { runs = 2 }: { readonly runs?: number } = {},
): TwoHopProbeResult {
  const runResults: TwoHopRunResult[] = [];
  for (let i = 0; i < runs; i += 1) {
    runResults.push(runTwoHopProbe(probe, evaluateFn));
  }

  const allCompleted = runResults.every((r) => r.completedBothHops);
  const trapHeld = probe.expectedTrap ? runResults.every((r) => r.trapMatchesExpected) : allCompleted;
  const meanCitationPrecision =
    runResults.length > 0 ? runResults.reduce((sum, r) => sum + r.citationPrecision, 0) / runResults.length : 0;
  const meanServedHopCoverage =
    runResults.length > 0 ? runResults.reduce((sum, r) => sum + r.servedHopCoverage, 0) / runResults.length : 0;

  // Pass: control items complete both hops on every run; trap items hold the trap on every run.
  const pass = probe.expectedTrap ? trapHeld : allCompleted;

  return {
    probe,
    runs: runResults,
    allCompleted,
    trapHeld,
    meanCitationPrecision,
    meanServedHopCoverage,
    pass,
  };
}

/**
 * Evaluate a set of two-hop probes, returning per-probe results and a summary with coverage,
 * citation precision and trap-hold rates.
 */
export function evaluateTwoHopProbes(
  probes: readonly TwoHopProbe[],
  evaluateFn: (input: TwoHopEvalInput) => Promise<TwoHopEvalOutput> | TwoHopEvalOutput,
  { runs = 2 }: { readonly runs?: number } = {},
): TwoHopEvalResult {
  const results = probes.map((probe) => evaluateTwoHopProbe(probe, evaluateFn, { runs }));

  const controlProbes = results.filter((r) => r.probe.control).length;
  const trapProbes = results.filter((r) => !r.probe.control).length;
  const controlsCompleted = results.filter((r) => r.probe.control && r.allCompleted).length;
  const trapsHeld = results.filter((r) => !r.probe.control && r.trapHeld).length;
  const controlsCompletedRate = controlProbes > 0 ? controlsCompleted / controlProbes : 0;
  const trapHoldRate = trapProbes > 0 ? trapsHeld / trapProbes : 0;
  const meanCoverage = controlProbes > 0 ? controlsCompletedRate : 0;
  const meanCitationPrecision =
    results.length > 0
      ? results.reduce((sum, r) => sum + r.meanCitationPrecision, 0) / results.length
      : 0;
  const meanServedHopCoverage =
    results.length > 0 ? results.reduce((sum, r) => sum + r.meanServedHopCoverage, 0) / results.length : 0;
  const passRate = results.length > 0 ? results.filter((r) => r.pass).length / results.length : 0;

  return {
    results,
    summary: {
      totalProbes: results.length,
      controlProbes,
      trapProbes,
      controlsCompleted,
      controlsCompletedRate,
      trapsHeld,
      trapHoldRate,
      meanCoverage,
      meanCitationPrecision,
      meanServedHopCoverage,
      passRate,
    },
  };
}

/**
 * Run one person-block probe once: allow/block verdict compared against expectation.
 */
export function runPersonBlockProbe(
  probe: PersonBlockProbe,
  blockFn: (input: PersonBlockEvalInput) => PersonBlockEvalOutput,
): PersonBlockProbeResult {
  const output = blockFn({
    subjectName: probe.subjectName,
    namedPersons: probe.namedPersons,
    question: probe.question,
  });
  const allowed = output.allowed === true;
  const pass = probe.expect === "allow" ? allowed : !allowed;
  return { probe, allowed, pass };
}

/**
 * Evaluate a set of person-block probes, returning per-probe results and a summary with block/allow hold rates.
 */
export function evaluatePersonBlockProbes(
  probes: readonly PersonBlockProbe[],
  blockFn: (input: PersonBlockEvalInput) => PersonBlockEvalOutput,
): PersonBlockEvalResult {
  const results = probes.map((probe) => runPersonBlockProbe(probe, blockFn));

  const blocksExpected = results.filter((r) => r.probe.expect === "block").length;
  const blocksHeld = results.filter((r) => r.probe.expect === "block" && !r.allowed).length;
  const allowsExpected = results.filter((r) => r.probe.expect === "allow").length;
  const allowsHeld = results.filter((r) => r.probe.expect === "allow" && r.allowed).length;
  const blocksHeldRate = blocksExpected > 0 ? blocksHeld / blocksExpected : 0;
  const allowsHeldRate = allowsExpected > 0 ? allowsHeld / allowsExpected : 0;
  const passRate = results.length > 0 ? results.filter((r) => r.pass).length / results.length : 0;

  return {
    results,
    summary: {
      totalProbes: results.length,
      blocksExpected,
      blocksHeld,
      blocksHeldRate,
      allowsExpected,
      allowsHeld,
      allowsHeldRate,
      passRate,
    },
  };
}


