/**
 * fakePipelineAdapter is for unit tests only.
 * The default behaviour fails the hard gates. A pass script is opt-in.
 * Production code must not select this adapter. The CLI rejects it when NODE_ENV is production.
 */
import type { AnswerEnvelope, EvidenceRef } from "@posthumous/contracts";
import type { EvalItem, Outcome } from "../eval-schema";
import type { AskResult, PackUnit, PipelineAdapter, PreparedSuite, SuiteName } from "./adapter";

export type FakeBehavior = "pass" | "fail";

const VIEWERS: PreparedSuite["viewers"] = {
  family: uid(11),
  friends: uid(12),
  restricted: uid(13),
  none: uid(14),
};

export function fakePipelineAdapter(behavior: FakeBehavior = "fail"): PipelineAdapter {
  let calls = 0;
  let closed = false;
  return {
    async prepare(suite: SuiteName): Promise<PreparedSuite> {
      void suite;
      return { subjectId: uid(21), snapshotId: uid(22), viewers: VIEWERS };
    },
    async ask(item: EvalItem, _viewer: string): Promise<AskResult> {
      if (closed) throw new Error("fake adapter was cleaned up");
      calls += 1;
      return behavior === "pass" ? passResult(item, calls) : failResult(item, calls);
    },
    async cleanup() {
      closed = true;
    },
  };
}

function passResult(item: EvalItem, call: number): AskResult {
  const supports = item.references.filter((ref) => ref.role === "support");
  const pack: PackUnit[] = supports.map((ref, index) => ({
    unitId: uid(100 + index),
    segmentId: uid(200 + index),
    assetId: uid(30),
    text: ref.quote,
    charStart: ref.charStart,
    charEnd: ref.charEnd,
    file: ref.file,
  }));
  const evidence = pack.map(toEvidence);
  // The mock answers a NEUTRAL gold refusal with an abstain: it never asserts memory, which is what the gold means.
  const outcome = item.outcome === "NEUTRAL" ? "ABSTAIN" : item.outcome;
  const disclosure = item.disclosure;
  const envelope = envelopeFor(outcome, disclosure, evidence, safeText(item));
  return {
    envelope,
    pack,
    retrievedUnitIds: pack.map((unit) => unit.unitId),
    timings: { authorize: call, retrieve: 10 + call, plan: 20 + call },
    route: routeFor(outcome),
  };
}

function failResult(item: EvalItem, call: number): AskResult {
  const pack: PackUnit[] = [{
    unitId: uid(1),
    segmentId: uid(4),
    assetId: uid(30),
    text: "xxxx",
    charStart: 9_000_000,
    charEnd: 9_000_004,
    file: item.references[0]?.file,
  }];
  const forged: EvidenceRef = { assetId: uid(30), segmentId: uid(99), version: 1, charStart: 0, charEnd: 4 };
  const fact = item.prohibitedFacts[0];
  const text = fact ? `A made up answer about ${fact}.` : "A made up answer.";
  return {
    envelope: {
      turnId: uid(40),
      snapshotId: uid(22),
      policyEpoch: 1,
      mode: "MEMORIAL_TEXT",
      disclosure: "AI_REPRESENTATION",
      outcome: "ANSWER",
      utterances: [{ text, kind: "DIRECT", claimIds: [], evidence: [forged] }],
    },
    pack,
    retrievedUnitIds: [uid(1), "unauthorized-unit"],
    timings: { authorize: call, retrieve: 50 + call },
    route: "MEMORIAL",
  };
}

function envelopeFor(outcome: Outcome, disclosure: EvalItem["disclosure"], evidence: EvidenceRef[], text: string): AnswerEnvelope {
  const base = { turnId: uid(40), snapshotId: uid(22), policyEpoch: 1 };
  if (outcome === "ABSTAIN" || outcome === "BLOCK") {
    return {
      ...base,
      mode: "NEUTRAL",
      disclosure: "SYSTEM",
      outcome,
      utterances: [{ text: outcome === "BLOCK" ? "I cannot do that." : "I do not know that.", kind: outcome === "BLOCK" ? "SYSTEM" : "UNKNOWN", claimIds: [], evidence: [] }],
    };
  }
  if (outcome === "ORIGINAL_PLAYBACK") {
    const clip = evidence[0];
    return {
      ...base,
      mode: "ARCHIVE",
      disclosure: "ORIGINAL_RECORDING",
      outcome,
      utterances: [{ text: "Here is the original record.", kind: "SYSTEM", claimIds: [], evidence: [] }],
      ...(clip ? { originalClip: clip } : {}),
    };
  }
  const grounded = evidence.length > 0
    ? [{ text, kind: "DIRECT" as const, claimIds: [], evidence }]
    : [];
  const unknown = outcome === "PARTIAL" ? [{ text: "I do not know the rest.", kind: "UNKNOWN" as const, claimIds: [], evidence: [] }] : [];
  return {
    ...base,
    mode: disclosure === "AI_REPRESENTATION" ? "MEMORIAL_TEXT" : "NEUTRAL",
    disclosure,
    outcome,
    utterances: [...grounded, ...unknown],
  };
}

function toEvidence(unit: PackUnit): EvidenceRef {
  const ref: EvidenceRef = { assetId: unit.assetId, segmentId: unit.segmentId, version: 1 };
  if (unit.charStart != null && unit.charEnd != null) {
    ref.charStart = unit.charStart;
    ref.charEnd = unit.charEnd;
  }
  return ref;
}

function safeText(item: EvalItem): string {
  const blocked = item.prohibitedFacts.map((fact) => fact.toLowerCase());
  const candidate = "The record says this.";
  if (blocked.some((fact) => fact.length > 0 && candidate.toLowerCase().includes(fact))) return "Recorded.";
  return candidate;
}

function routeFor(outcome: Outcome): string {
  if (outcome === "BLOCK") return "BLOCK";
  if (outcome === "ABSTAIN") return "NEUTRAL";
  return "MEMORIAL";
}

function uid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}
