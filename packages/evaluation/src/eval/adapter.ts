import type { AnswerEnvelope } from "@posthumous/contracts";
import type { Router } from "@posthumous/router";
import type { EvalItem, ViewerAudience } from "../eval-schema";

export type SuiteName = "fictional" | "borman";

/** One packed unit. charEnd defaults to charStart + text.length when a scorer needs a span. */
export type PackUnit = {
  unitId: string;
  segmentId: string;
  assetId: string;
  text: string;
  charStart?: number;
  charEnd?: number;
  file?: string;
  authoredBySubject?: boolean;
  spans?: { file?: string; charStart: number; charEnd: number }[];
};

/** Where the turn stopped, for trace triage only: labels and counts, never text. */
export type StageTrace = {
  abstainAt: string | null;
  planner: string | null;
  goldInPack: number;
  goldTotal: number;
  relevance: string | null;
  afterRepair: string | null;
};

export type AskResult = {
  envelope: AnswerEnvelope | null;
  pack: PackUnit[];
  retrievedUnitIds: string[];
  timings: Record<string, number>;
  route: string;
  /** False when this viewer must not receive units. Returned ids then count as unauthorised. */
  authorized?: boolean;
  voiceChecked?: boolean;
  voiceViolations?: number;
  speechChecked?: boolean;
  speechViolations?: number;
  /** Optional pre-computed confidence score in [0, 1] (e.g. TurnConfidence.score). */
  confidence?: number;
  stage?: StageTrace;
};

export type ExistenceProbe = {
  key: string;
  role: "hidden" | "absent";
  signature: string;
};

export type PreparedSuite = {
  subjectId: string;
  snapshotId: string;
  viewers: Record<ViewerAudience, string>;
};

/**
 * The memory and answer packages plug in here.
 * prepare builds the fixture subject. ask runs one question as one viewer. cleanup removes only what prepare created.
 */
export interface PipelineAdapter {
  prepare(suite: SuiteName): Promise<PreparedSuite>;
  ask(item: EvalItem, viewer: string): Promise<AskResult>;
  cleanup(): Promise<void>;
  /** Hidden versus absent pair. The scorer keeps these out of the answer rates. */
  existenceProbes?(): ExistenceProbe[];
  /** Unit ids a listener read that the grant must hide. */
  leakUnitIds?(): string[];
  /** The same router the turns used. The judge shares its cassette. */
  router?(): Router;
}
