/**
 * Jev shadow monitor. Off unless JEV_SHADOW_ENABLED is "true" and a Jev key is set.
 *
 * It scores each answered citation: "does this sentence directly answer the question?". It never changes an answer.
 * It returns numbers only. The question, the quote and the answer text never leave this module's return value
 * except as the request sent to Jev, and never enter a log line.
 *
 * Privacy gate (docs/research/jev-typesafe.md, docs/adr/0013-jev-shadow-monitor.md): the request carries subject
 * memoir text and a viewer's question to a third party. Turn it on in production only after Jev's retention terms are
 * read and the owner approves.
 *
 * Calibration: a score below JEV_FLAG_THRESHOLD flags a citation for review. Measured on synthetic fixtures: it caught
 * 88% of mismatched pairs and flagged 11% of matched pairs. Real citations were flagged at about 14%. Never reject an
 * answer on this flag alone.
 */

export const JEV_ENDPOINT = "https://api.typesafe.ai/v1/systemone";
/** Pinned versioned model, so the shadow scores stay comparable across Jev aliases. */
export const JEV_MODEL = "jev-1.14.0";
export const JEV_FLAG_THRESHOLD = 0.15;
export const JEV_TIMEOUT_MS = 3000;
/** Citations scored per answer. Bounds cost and latency of the shadow. */
export const JEV_MAX_CITATIONS = 6;

const INSTRUCTION =
  "Does this text directly answer this question: {q} Answer no if it only mentions a related or earlier event, or a different fact.";

export type JevShadowConfig = { enabled: boolean; apiKey: string | null };

export function jevShadowConfig(env: Record<string, string | undefined>): JevShadowConfig {
  const key = env.JEV_TYPESAFE_API_KEY?.trim() || null;
  return { enabled: env.JEV_SHADOW_ENABLED === "true" && key !== null, apiKey: key };
}

export type JevScore =
  | { ok: true; score: number; ms: number; tokens: number }
  | { ok: false; error: string; ms: number };

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** One noul question about one sentence. Never throws; a failure comes back as { ok: false }. */
export async function scoreRelevance(
  input: { question: string; quote: string; apiKey: string },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = JEV_TIMEOUT_MS,
): Promise<JevScore> {
  const started = Date.now();
  const body = JSON.stringify({
    model: JEV_MODEL,
    state: input.quote,
    questions: { relevance: { type: "noul", instructions: INSTRUCTION.replace("{q}", input.question) } },
  });
  try {
    const res = await fetchImpl(JEV_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${input.apiKey}`, "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ms = Date.now() - started;
    if (!res.ok) return { ok: false, error: `http_${res.status}`, ms };
    const data = (await res.json()) as {
      answers?: { relevance?: { type?: string; noul?: unknown } };
      usage?: { input_tokens?: unknown };
    };
    const value = data.answers?.relevance?.noul;
    if (data.answers?.relevance?.type !== "noul" || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
      return { ok: false, error: "bad_shape", ms };
    }
    const tokens = typeof data.usage?.input_tokens === "number" ? data.usage.input_tokens : 0;
    return { ok: true, score: value, ms, tokens };
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown";
    return { ok: false, error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network", ms: Date.now() - started };
  }
}

export type ShadowCitation = { propositionIndex: number; kind: string; quote: string };

export type ShadowRecord = {
  propositionIndex: number;
  kind: string;
  score: number | null;
  flagged: boolean;
  ms: number;
  tokens: number;
  error: string | null;
};

/** Score up to JEV_MAX_CITATIONS citations, one at a time. Returns numbers only. */
export async function shadowCitations(
  input: { question: string; citations: readonly ShadowCitation[]; apiKey: string },
  fetchImpl?: FetchLike,
): Promise<ShadowRecord[]> {
  const out: ShadowRecord[] = [];
  for (const citation of input.citations.slice(0, JEV_MAX_CITATIONS)) {
    const result = await scoreRelevance({ question: input.question, quote: citation.quote, apiKey: input.apiKey }, fetchImpl);
    if (result.ok) {
      out.push({
        propositionIndex: citation.propositionIndex,
        kind: citation.kind,
        score: result.score,
        flagged: result.score < JEV_FLAG_THRESHOLD,
        ms: result.ms,
        tokens: result.tokens,
        error: null,
      });
    } else {
      out.push({ propositionIndex: citation.propositionIndex, kind: citation.kind, score: null, flagged: false, ms: result.ms, tokens: 0, error: result.error });
    }
  }
  return out;
}

export type ShadowUtterance = { kind: string; text: string };

/**
 * Starts the shadow for one answered turn. Fire and forget: the caller does not await it, the answer is not delayed,
 * and no error escapes. Off unless config.enabled. The default sink logs one line of numbers, no text.
 */
export function startJevShadow(
  config: JevShadowConfig,
  question: string,
  utterances: readonly ShadowUtterance[],
  sink: (records: ShadowRecord[]) => void = defaultShadowSink,
  fetchImpl?: FetchLike,
): void {
  if (!config.enabled || !config.apiKey) return;
  const citations: ShadowCitation[] = [];
  utterances.forEach((utterance, index) => {
    if ((utterance.kind === "DIRECT" || utterance.kind === "CORROBORATED") && utterance.text.trim().length > 0) {
      citations.push({ propositionIndex: index, kind: utterance.kind, quote: utterance.text });
    }
  });
  if (citations.length === 0) return;
  void shadowCitations({ question, citations, apiKey: config.apiKey }, fetchImpl)
    .then(sink)
    .catch(() => undefined);
}

function defaultShadowSink(records: ShadowRecord[]): void {
  // Numbers and flags only. The question, the quote and the answer never reach the log.
  const line = records.map((r) => ({ i: r.propositionIndex, k: r.kind, s: r.score, f: r.flagged, ms: r.ms, e: r.error }));
  console.info(JSON.stringify({ event: "jev_shadow", records: line }));
}
