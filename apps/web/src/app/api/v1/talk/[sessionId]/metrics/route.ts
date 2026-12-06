import { withActor } from "@posthumous/db";
import { isMongoConfigured, recordTalkMetrics, type TalkTransport } from "@posthumous/telemetry";
import { z } from "zod";
import { handle, json, problem, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";
import { TalkMetricsPayloadSchema, type TalkMetricsPayload } from "@/lib/talk/metrics-payload";

const SessionIdSchema = z.string().uuid();

function resolveDominantTransport(transports: TalkMetricsPayload["transports"]): TalkTransport {
  const active: Array<"pcm_stream" | "blob_fallback" | "ws_live"> = [];
  if (transports.pcmStream > 0) active.push("pcm_stream");
  if (transports.blobFallback > 0) active.push("blob_fallback");
  if (transports.wsLive > 0) active.push("ws_live");
  if (active.length === 0) return "none";
  if (active.length === 1) return active[0]!;
  return "mixed";
}

/**
 * Strictly metadata-only voice-loop telemetry intake for a talk session.
 *
 * Invariant 1: session ownership is verified under `withActor` (RLS enforced, never `withOwner`).
 * Invariant 7: `TalkMetricsPayloadSchema` is a recursive `z.strictObject` that accepts only bounded
 * non-negative numbers (or `null`) and the closed `locale` enum. Any extra key, transcript, prompt,
 * audio payload or non-finite number is rejected with 400 before any database query or log emission.
 * Persists best-effort to MongoDB `talk_metrics` when configured; logs error name only on failure.
 * `json()` sets `cache-control: no-store`.
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({
      key: `talk:metrics:${actor.accountId}`,
      limit: 60,
      windowSec: 60,
    });
    if (limited) return limited;
    const id = SessionIdSchema.parse(sessionId);
    const body = await readJson(request);
    const validated = TalkMetricsPayloadSchema.parse(body);

    const session = await withActor(actor, async (tx) => {
      return tx
        .selectFrom("sessions")
        .select(["id", "workspace_id", "subject_id"])
        .where("id", "=", id)
        .where("viewer_id", "=", actor.accountId)
        .executeTakeFirst();
    });

    if (!session) {
      return problem(404, "session_not_found");
    }

    console.info("talk.metrics", JSON.stringify({ sessionId: id, ...validated }));

    if (isMongoConfigured()) {
      try {
        await recordTalkMetrics({
          sessionId: id,
          ...(typeof session.workspace_id === "string" ? { workspaceId: session.workspace_id } : {}),
          ...(typeof session.subject_id === "string" ? { subjectId: session.subject_id } : {}),
          ...(validated.locale ? { locale: validated.locale } : {}),
          transport: resolveDominantTransport(validated.transports),
          turnCount: validated.turnCount,
          ttfaMs: validated.ttfaMs.p50Ms,
          ttfaP95Ms: validated.ttfaMs.p95Ms,
          ttfaMaxMs: validated.ttfaMs.maxMs,
          sttCommitMs: validated.sttCommitMs.p50Ms,
          sttCommitP95Ms: validated.sttCommitMs.p95Ms,
          firstLineMs: validated.firstLineSseMs.p50Ms,
          firstLineP95Ms: validated.firstLineSseMs.p95Ms,
          firstAudioMs: validated.firstAudioMs.p50Ms,
          firstAudioP95Ms: validated.firstAudioMs.p95Ms,
          bargeInCutMs: validated.bargeIn.stopP50Ms,
          bargeInCutP95Ms: validated.bargeIn.stopP95Ms,
          decisiveBargeIns: validated.bargeIn.decisiveCount,
          falseBargeIns: validated.bargeIn.falseBargeInSuppressedCount,
          backchannelHolds: validated.bargeIn.backchannelHoldCount,
          backchannelResumes: validated.bargeIn.backchannelResumeCount,
          echoGraceSuppressed: validated.bargeIn.echoGraceSuppressedCount,
          ambientNoiseSuppressed: validated.bargeIn.ambientNoiseSuppressedCount,
          prefetchDispatched: validated.prefetch.dispatchedCount,
          prefetchHits: validated.prefetch.hitCount,
          prefetchMisses: validated.prefetch.missCount,
          prefetchAborted: validated.prefetch.abortedCount,
          provenanceVerified: validated.provenance.verifiedCount,
          provenanceRejected: validated.provenance.rejectedCount,
          transportCounts: validated.transports,
          createdAt: new Date(),
        });
      } catch (err) {
        const errorName = err instanceof Error && err.name ? err.name : "Error";
        console.warn("talk.metrics.persist_failed", errorName);
      }
    }

    return json({ ok: true }, 200);
  });
}
