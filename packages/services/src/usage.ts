import { EXPORT_IN_FLIGHT_STALE_MINUTES, UuidSchema, loadLimits } from "@posthumous/contracts";
import { sql } from "@posthumous/db";
import { z } from "zod";
import { requireAbac } from "./abac-context";
import { runRead } from "./execute";
import type { ServiceActor } from "./types";

export const GetMemorialUsageSummarySchema = z.strictObject({
  subjectId: UuidSchema,
});

export type GetMemorialUsageSummaryInput = z.infer<typeof GetMemorialUsageSummarySchema>;

export const MemorialUsageSummarySchema = z.strictObject({
  subjectId: UuidSchema,
  voice: z.strictObject({
    usedSecondsToday: z.number().int().nonnegative(),
    dailyLimitSeconds: z.number().int().positive(),
    remainingSeconds: z.number().int().nonnegative(),
    callsToday: z.number().int().nonnegative(),
    activeReplicas: z.number().int().nonnegative(),
  }),
  archive: z.strictObject({
    approvedStories: z.number().int().nonnegative(),
    approvedClaims: z.number().int().nonnegative(),
    publishedSnapshots: z.number().int().nonnegative(),
  }),
  operations: z.strictObject({
    readyExports: z.number().int().nonnegative(),
    inFlightExports: z.number().int().nonnegative(),
    pendingJobs: z.number().int().nonnegative(),
    failedJobs: z.number().int().nonnegative(),
    latestErasureState: z.string().min(1).max(64).nullable(),
  }),
});

export type MemorialUsageSummary = z.infer<typeof MemorialUsageSummarySchema>;

function toNonNegativeInt(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.trunc(n);
}

function toNonNegativeRoundedSeconds(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

/**
 * Returns metadata-only voice allowance, archive readiness, and background operations counts
 * for a single memorial.
 *
 * Runs strictly under `runRead` (`withActor` + forced RLS, Invariant 1) and enforces ABAC
 * `"manage_access"` so listeners and unauthorised callers receive 403 `forbidden`.
 * Never reads, returns, or logs subject content, titles, transcripts, emails, or provider keys (Invariant 7).
 */
export async function getMemorialUsageSummary(
  actor: ServiceActor,
  input: GetMemorialUsageSummaryInput,
): Promise<MemorialUsageSummary> {
  const validated = GetMemorialUsageSummarySchema.parse(input);
  const dailyLimitSeconds = loadLimits().limits.synthetic_voice_minutes_per_viewer_day * 60;

  return runRead(actor, async ({ tx }) => {
    await requireAbac(tx, actor.accountId, validated.subjectId, "manage_access", {
      action: "usage.read",
      targetType: "subject",
      targetId: validated.subjectId,
      traceId: actor.traceId,
    });

    const speechResult = await sql<{
      used_seconds_today: string | number | null;
      calls_today: string | number | null;
    }>`
      select
        coalesce(sum(units), 0) as used_seconds_today,
        count(*)::int as calls_today
      from speech_usage
      where account_id = ${actor.accountId}::uuid
        and feature = 'tts'
        and unit_kind = 'audio_seconds'
        and created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc')
    `.execute(tx);

    const replicaResult = await sql<{ active_replicas: string | number | null }>`
      select count(*)::int as active_replicas
      from replicas
      where subject_id = ${validated.subjectId}::uuid
        and modality = 'VOICE'
        and state = 'ACTIVE'
    `.execute(tx);

    const assetsResult = await sql<{ approved_stories: string | number | null }>`
      select count(*)::int as approved_stories
      from assets
      where subject_id = ${validated.subjectId}::uuid
        and state = 'APPROVED'
        and not exists (select 1 from uploads u where u.asset_id = assets.id)
    `.execute(tx);

    const claimsResult = await sql<{ approved_claims: string | number | null }>`
      select count(*)::int as approved_claims
      from claims
      where subject_id = ${validated.subjectId}::uuid
        and review_state = 'APPROVED'
    `.execute(tx);

    const snapshotsResult = await sql<{ published_snapshots: string | number | null }>`
      select count(*)::int as published_snapshots
      from snapshots
      where subject_id = ${validated.subjectId}::uuid
        and status = 'PUBLISHED'
    `.execute(tx);

    const exportsResult = await sql<{
      ready_exports: string | number | null;
      in_flight_exports: string | number | null;
    }>`
      select
        count(*) filter (where state = 'READY' and (expires_at is null or expires_at > now()))::int as ready_exports,
        count(*) filter (
          where state in ('REQUESTED', 'BUILDING')
            and created_at > now() - make_interval(mins => ${EXPORT_IN_FLIGHT_STALE_MINUTES})
        )::int as in_flight_exports
      from exports
      where subject_id = ${validated.subjectId}::uuid
    `.execute(tx);

    const jobsResult = await sql<{
      pending_jobs: string | number | null;
      failed_jobs: string | number | null;
    }>`
      select
        count(*) filter (where state in ('PENDING', 'RUNNING'))::int as pending_jobs,
        count(*) filter (where state in ('FAILED_RETRYABLE', 'FAILED_PERMANENT', 'DEAD_LETTER'))::int as failed_jobs
      from workflow_jobs
      where subject_id = ${validated.subjectId}::uuid
    `.execute(tx);

    const erasureResult = await sql<{ state: string }>`
      select state
      from erasure_requests
      where subject_id = ${validated.subjectId}::uuid
      order by created_at desc
      limit 1
    `.execute(tx);

    const usedSecondsToday = toNonNegativeRoundedSeconds(speechResult.rows[0]?.used_seconds_today);
    const remainingSeconds = Math.max(0, dailyLimitSeconds - usedSecondsToday);

    return MemorialUsageSummarySchema.parse({
      subjectId: validated.subjectId,
      voice: {
        usedSecondsToday,
        dailyLimitSeconds,
        remainingSeconds,
        callsToday: toNonNegativeInt(speechResult.rows[0]?.calls_today),
        activeReplicas: toNonNegativeInt(replicaResult.rows[0]?.active_replicas),
      },
      archive: {
        approvedStories: toNonNegativeInt(assetsResult.rows[0]?.approved_stories),
        approvedClaims: toNonNegativeInt(claimsResult.rows[0]?.approved_claims),
        publishedSnapshots: toNonNegativeInt(snapshotsResult.rows[0]?.published_snapshots),
      },
      operations: {
        readyExports: toNonNegativeInt(exportsResult.rows[0]?.ready_exports),
        inFlightExports: toNonNegativeInt(exportsResult.rows[0]?.in_flight_exports),
        pendingJobs: toNonNegativeInt(jobsResult.rows[0]?.pending_jobs),
        failedJobs: toNonNegativeInt(jobsResult.rows[0]?.failed_jobs),
        latestErasureState: erasureResult.rows[0]?.state ?? null,
      },
    });
  });
}
