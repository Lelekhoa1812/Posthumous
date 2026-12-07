import { decide } from "@posthumous/core";
import type { Tx } from "@posthumous/db";
import { parseVoiceRef, type VoiceRef } from "@posthumous/voice";
import { buildAbacBundle } from "./abac-context";

export type ActiveFishVoice = {
  replicaId: string;
  workspaceId: string;
  ref: VoiceRef;
  fishModel: string | null;
  calibratedGainDb?: number;
};

/** Reads the finite calibrated loudness prior (dB, clamped to [-9, +9]) from a replica's quality JSON. */
export function readCalibratedGainDb(quality: unknown): number | undefined {
  if (!quality || typeof quality !== "object" || Array.isArray(quality)) return undefined;
  const raw = (quality as { calibratedGainDb?: unknown }).calibratedGainDb;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  return Math.max(-9, Math.min(9, raw));
}

/**
 * True when ABAC lets this account hear the subject's voice: a steward, or a live MEMORIAL_VOICE grant,
 * with the voice consent, the synthetic_voice flag and the posthumous rules all satisfied.
 * Returns false for a missing subject. It never throws on a decision.
 */
export async function memorialVoicePermitted(tx: Tx, accountId: string, subjectId: string): Promise<boolean> {
  const bundle = await buildAbacBundle(tx, accountId, subjectId);
  if (!bundle) return false;
  return decide(bundle.actor, "memorial_voice", bundle.resource, bundle.context).allow;
}

/**
 * The subject's one ACTIVE voice replica, when it is a Fish voice (ADR 0011 §1).
 * Null when there are no active voices, several, or the voice belongs to another provider.
 */
export async function activeFishVoice(tx: Tx, subjectId: string): Promise<ActiveFishVoice | null> {
  const rows = await tx
    .selectFrom("replicas")
    .select(["id", "workspace_id", "opaque_provider_ref", "fish_model", "quality"])
    .where("subject_id", "=", subjectId)
    .where("state", "=", "ACTIVE")
    .execute();
  if (rows.length !== 1) return null;
  const row = rows[0]!;
  const ref = row.opaque_provider_ref ? parseVoiceRef(row.opaque_provider_ref) : null;
  if (!ref || ref.provider !== "fish_audio") return null;
  const calibratedGainDb = readCalibratedGainDb(row.quality);
  return {
    replicaId: row.id,
    workspaceId: row.workspace_id,
    ref,
    fishModel: row.fish_model,
    ...(calibratedGainDb !== undefined ? { calibratedGainDb } : {}),
  };
}
