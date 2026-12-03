/**
 * Per-turn stage timestamps for the talk room (mission T9). Numbers only: no text, audio or ids beyond the turn's
 * request id, which never leaves the browser. Kept in memory for the last MAX_TURNS turns and readable from
 * `window.__talkLatency` for measurement sessions. Nothing here is sent anywhere.
 *
 * Stages, in order for a hands-free turn:
 *   speechEnd    the user's last voiced frame (the end-of-turn wait is included in speechEnd->transcribed)
 *   transcribed  the transcription route answered
 *   sent         the turn request was sent
 *   accepted     the server's `accepted` event arrived
 *   answer       the `answer` event arrived (the grounded reply is complete)
 *   firstAudio   the memorial's voice started playing
 * Typed or hold-to-talk turns start at `sent`.
 */

export const LATENCY_STAGES = ["speechEnd", "transcribed", "sent", "accepted", "answer", "firstAudio"] as const;
export type LatencyStage = (typeof LATENCY_STAGES)[number];

export type TurnTiming = { requestId: string | null; marks: Partial<Record<LatencyStage, number>> };

export const MAX_TURNS = 50;

export type LatencySummary = {
  turns: number;
  /** Milliseconds between consecutive stages present on a turn, p50 and p95 over turns that have both. */
  stages: Partial<Record<`${LatencyStage}->${LatencyStage}`, { n: number; p50: number; p95: number }>>;
  /** speechEnd to firstAudio: the listener's wait. */
  voiceToVoice: { n: number; p50: number; p95: number } | null;
};

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[index]!;
}

function stat(values: number[]): { n: number; p50: number; p95: number } {
  const sorted = [...values].sort((a, b) => a - b);
  return { n: sorted.length, p50: Math.round(percentile(sorted, 0.5)), p95: Math.round(percentile(sorted, 0.95)) };
}

export class LatencyLog {
  private turns: TurnTiming[] = [];
  /** A spoken turn that has ended but has no request id yet. */
  private open: TurnTiming | null = null;

  constructor(private readonly now: () => number) {}

  /**
   * The user's spoken turn ended. `decisionLagMs` is how long ago the last voiced frame was (the end-of-turn wait), so
   * speechEnd is when the user actually stopped talking. Starts a record that the next `sent` mark adopts.
   */
  speechEnded(decisionLagMs = 0): void {
    this.open = { requestId: null, marks: { speechEnd: this.now() - Math.max(0, decisionLagMs) } };
  }

  transcribed(): void {
    if (this.open) this.open.marks.transcribed = this.now();
  }

  /** A turn request was sent. Adopts the open spoken record, or starts a typed one. */
  sent(requestId: string): void {
    const record = this.open ?? { requestId: null, marks: {} };
    this.open = null;
    record.requestId = requestId;
    record.marks.sent = this.now();
    this.turns.push(record);
    if (this.turns.length > MAX_TURNS) this.turns.shift();
  }

  /** Marks a later stage once per turn. Later repeats (a replayed line) are ignored. */
  mark(requestId: string, stage: Exclude<LatencyStage, "speechEnd" | "transcribed" | "sent">): void {
    const record = this.turns.find((turn) => turn.requestId === requestId);
    if (record && record.marks[stage] === undefined) record.marks[stage] = this.now();
  }

  records(): readonly TurnTiming[] {
    return this.turns;
  }

  summary(): LatencySummary {
    const stages: LatencySummary["stages"] = {};
    for (let i = 0; i + 1 < LATENCY_STAGES.length; i += 1) {
      const from = LATENCY_STAGES[i]!;
      const to = LATENCY_STAGES[i + 1]!;
      const values = this.turns.flatMap((turn) => {
        const a = turn.marks[from];
        const b = turn.marks[to];
        return a !== undefined && b !== undefined ? [b - a] : [];
      });
      if (values.length > 0) stages[`${from}->${to}`] = stat(values);
    }
    const v2v = this.turns.flatMap((turn) => {
      const a = turn.marks.speechEnd;
      const b = turn.marks.firstAudio;
      return a !== undefined && b !== undefined ? [b - a] : [];
    });
    return { turns: this.turns.length, stages, voiceToVoice: v2v.length > 0 ? stat(v2v) : null };
  }
}

let shared: LatencyLog | null = null;

/** The room's log. In a browser it is also readable as `window.__talkLatency` for measurement. */
export function talkLatency(): LatencyLog {
  if (!shared) {
    shared = new LatencyLog(() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
    if (typeof window !== "undefined") (window as unknown as { __talkLatency?: LatencyLog }).__talkLatency = shared;
  }
  return shared;
}
