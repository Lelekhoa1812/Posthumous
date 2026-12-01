import type { ConsentDecision, ConsentPurpose } from "@posthumous/contracts";

export type ConsentEventInput = {
  id: string;
  purpose: ConsentPurpose;
  decision: ConsentDecision;
  version: number;
  createdAt: string;
  expiresAt?: string | null;
};

export type ConsentSnapshot = {
  purpose: ConsentPurpose;
  version: number;
  state: ConsentDecision;
  eventId: string;
  expiresAt: string | null;
};

export type ConsentRejection = {
  eventId: string;
  reason: "duplicate_event" | "duplicate_decision" | "illegal_transition" | "version_not_terminal" | "stale_version";
};

export type ConsentFold = {
  states: ConsentSnapshot[];
  rejected: ConsentRejection[];
};

const NEXT: Record<string, readonly ConsentDecision[]> = {
  "": ["PENDING", "REJECTED"],
  PENDING: ["VERIFIED", "REJECTED"],
  VERIFIED: ["ACTIVE", "REJECTED"],
  ACTIVE: ["REVOKED", "EXPIRED"],
  REJECTED: [],
  REVOKED: [],
  EXPIRED: [],
};

const TERMINAL = new Set<ConsentDecision>(["REJECTED", "REVOKED", "EXPIRED"]);

type Cursor = {
  version: number;
  state: ConsentDecision;
  eventId: string;
  expiresAt: string | null;
  decisions: Set<ConsentDecision>;
};

function time(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

/**
 * Folds an append-only consent_events list into one current row per purpose.
 * Order is version, then createdAt, then id. Input order does not matter.
 * A new version starts only after the previous version is terminal.
 */
export function foldConsent(events: readonly ConsentEventInput[], now?: string): ConsentFold {
  const rejected: ConsentRejection[] = [];
  const seenIds = new Set<string>();
  const sorted = [...events].sort((left, right) => {
    if (left.purpose < right.purpose) return -1;
    if (left.purpose > right.purpose) return 1;
    if (left.version !== right.version) return left.version - right.version;
    const delta = time(left.createdAt) - time(right.createdAt);
    if (delta !== 0) return delta;
    if (left.id < right.id) return -1;
    if (left.id > right.id) return 1;
    return 0;
  });

  const current = new Map<ConsentPurpose, Cursor>();

  for (const event of sorted) {
    if (seenIds.has(event.id)) {
      rejected.push({ eventId: event.id, reason: "duplicate_event" });
      continue;
    }
    seenIds.add(event.id);
    const cursor = current.get(event.purpose);
    if (!cursor) {
      const allowed = NEXT[""] ?? [];
      if (!allowed.includes(event.decision)) {
        rejected.push({ eventId: event.id, reason: "illegal_transition" });
        continue;
      }
      current.set(event.purpose, {
        version: event.version,
        state: event.decision,
        eventId: event.id,
        expiresAt: event.expiresAt ?? null,
        decisions: new Set([event.decision]),
      });
      continue;
    }
    if (event.version < cursor.version) {
      rejected.push({ eventId: event.id, reason: "stale_version" });
      continue;
    }
    if (event.version > cursor.version) {
      if (!TERMINAL.has(cursor.state)) {
        rejected.push({ eventId: event.id, reason: "version_not_terminal" });
        continue;
      }
      const allowed = NEXT[""] ?? [];
      if (!allowed.includes(event.decision)) {
        rejected.push({ eventId: event.id, reason: "illegal_transition" });
        continue;
      }
      current.set(event.purpose, {
        version: event.version,
        state: event.decision,
        eventId: event.id,
        expiresAt: event.expiresAt ?? null,
        decisions: new Set([event.decision]),
      });
      continue;
    }
    if (cursor.decisions.has(event.decision)) {
      rejected.push({ eventId: event.id, reason: "duplicate_decision" });
      continue;
    }
    const allowed = NEXT[cursor.state] ?? [];
    if (!allowed.includes(event.decision)) {
      rejected.push({ eventId: event.id, reason: "illegal_transition" });
      continue;
    }
    cursor.decisions.add(event.decision);
    cursor.state = event.decision;
    cursor.eventId = event.id;
    if (event.expiresAt) cursor.expiresAt = event.expiresAt;
  }

  const nowMs = now == null ? null : Date.parse(now);
  const states: ConsentSnapshot[] = [...current.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([purpose, cursor]) => {
      let state = cursor.state;
      if (state === "ACTIVE" && cursor.expiresAt && nowMs != null && !Number.isNaN(nowMs)) {
        const expiry = Date.parse(cursor.expiresAt);
        if (!Number.isNaN(expiry) && expiry <= nowMs) state = "EXPIRED";
      }
      return {
        purpose,
        version: cursor.version,
        state,
        eventId: cursor.eventId,
        expiresAt: cursor.expiresAt,
      };
    });

  return { states, rejected };
}
