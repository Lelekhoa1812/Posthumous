import type { MemorialRole, ReplicaState } from "@posthumous/contracts";
import type { StatusTone } from "@/components/ui/status-pill";
import type { NavMessages } from "./i18n/messages";

export function roleLabel(t: NavMessages, role: MemorialRole): string {
  const map: Record<MemorialRole, string> = {
    keeper: t.roleKeeper,
    self: t.roleSelf,
    executor: t.roleExecutor,
    contributor: t.roleContributor,
    reviewer: t.roleReviewer,
    listener: t.roleListener,
    operator: t.roleOperator,
  };
  return map[role];
}

export function lifecycleLabel(t: NavMessages, state: string): { label: string; tone: StatusTone } {
  switch (state) {
    case "DRAFT":
      return { label: t.stateDraft, tone: "neutral" };
    case "ENROLLED":
      return { label: t.stateEnrolled, tone: "neutral" };
    case "ACTIVE":
      return { label: t.stateActive, tone: "ok" };
    case "ACTIVE_MEMORIAL":
      return { label: t.stateMemorial, tone: "ok" };
    default:
      return { label: t.stateOther, tone: "warn" };
  }
}

export function voiceSummary(t: NavMessages, state: ReplicaState | null): { label: string; tone: StatusTone } {
  switch (state) {
    case null:
      return { label: t.voiceNone, tone: "neutral" };
    case "ACTIVE":
      return { label: t.voiceActive, tone: "ai" };
    case "APPROVED":
      return { label: t.voiceReady, tone: "ok" };
    case "PROVISIONING":
    case "VALIDATING":
    case "ELIGIBILITY_PENDING":
      return { label: t.voiceBuilding, tone: "warn" };
    case "SUSPENDED":
      return { label: t.voiceSuspended, tone: "neutral" };
    default:
      return { label: t.voiceFailed, tone: "danger" };
  }
}

/** One sentence for the keeper that joins who may visit and where the voice is. */
export function memorialStatus(
  t: NavMessages,
  m: { lifecycleState: string; deceasedAttested: boolean; voiceState: ReplicaState | null },
): { text: string; tone: StatusTone } {
  if (m.deceasedAttested && m.lifecycleState !== "ACTIVE_MEMORIAL") return { text: t.statusPrivate, tone: "neutral" };
  switch (m.voiceState) {
    case null:
    case "DELETED":
    case "DELETING":
    case "DISABLED":
      return { text: t.statusVoiceNone, tone: "neutral" };
    case "ACTIVE":
      return { text: t.statusVoiceActive, tone: "ok" };
    case "APPROVED":
      return { text: t.statusVoiceReady, tone: "ok" };
    case "PROVISIONING":
    case "VALIDATING":
    case "ELIGIBILITY_PENDING":
      return { text: t.statusVoiceBuilding, tone: "warn" };
    case "SUSPENDED":
      return { text: t.statusVoiceResting, tone: "neutral" };
    default:
      return { text: t.statusVoiceFailed, tone: "warn" };
  }
}

/** "about 40 seconds", "about 2 minutes": gathered speech in words, not a counter. */
export function speechInWords(t: NavMessages, ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 90) return `${Math.max(5, Math.round(s / 5) * 5)} ${t.unitSeconds}`;
  const m = Math.round(s / 60);
  return `${m} ${m === 1 ? t.unitMinute : t.unitMinutes}`;
}

export function replicaStateLabel(t: NavMessages, state: ReplicaState): { label: string; tone: StatusTone } {
  const map: Partial<Record<ReplicaState, { label: string; tone: StatusTone }>> = {
    PROVISIONING: { label: t.replicaProvisioning, tone: "warn" },
    VALIDATING: { label: t.replicaValidating, tone: "warn" },
    APPROVED: { label: t.replicaApproved, tone: "ok" },
    ACTIVE: { label: t.replicaActive, tone: "ai" },
    SUSPENDED: { label: t.replicaSuspended, tone: "neutral" },
    FAILED: { label: t.replicaFailed, tone: "danger" },
    DELETING: { label: t.replicaDeleting, tone: "neutral" },
    DELETED: { label: t.replicaDeleted, tone: "neutral" },
  };
  return map[state] ?? { label: state, tone: "neutral" };
}

export function formatSeconds(ms: number): string {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`;
}
